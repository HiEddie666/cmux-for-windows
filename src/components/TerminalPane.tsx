import { useEffect, useRef } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import type { FitAddon as FitAddonType } from 'xterm-addon-fit';
import type { Terminal as XTerm } from 'xterm';
import 'xterm/css/xterm.css';
import { PaneExitEvent, terminalBridge } from '../lib/tauri';
import { useAppStore } from '../store/appStore';

interface TerminalPaneProps {
  workspaceId: string;
  paneId: string;
}

const createPreviewMessage = (workspaceId: string, paneId: string, shellType: string) => [
  'Browser preview mode: terminal session bridge is inactive.',
  '',
  `workspace: ${workspaceId}`,
  `pane: ${paneId}`,
  `shell: ${shellType}`,
];

const supportsInteractiveTerminal = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  typeof document !== 'undefined';

export function TerminalPane({ workspaceId, paneId }: TerminalPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shellType = useAppStore(
    (state) => state.workspaces.find((workspace) => workspace.id === workspaceId)?.panes[paneId]?.shellType ?? null,
  );
  const setPaneRuntimeState = useAppStore((state) => state.setPaneRuntimeState);
  const canUseInteractiveTerminal = supportsInteractiveTerminal();
  const getCurrentPane = () =>
    useAppStore.getState().workspaces.find((workspace) => workspace.id === workspaceId)?.panes[paneId];
  const paneExistsInStore = () => Boolean(getCurrentPane());
  const getCurrentSessionId = () => getCurrentPane()?.sessionId;

  useEffect(() => {
    if (!shellType || canUseInteractiveTerminal) {
      return;
    }

    if (getCurrentPane()?.status !== 'idle') {
      return;
    }

    setPaneRuntimeState(workspaceId, paneId, {
      status: 'idle',
      statusReason: 'Terminal preview is inactive in this environment.',
      sessionId: null,
    });
  }, [canUseInteractiveTerminal, paneId, setPaneRuntimeState, shellType, workspaceId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !shellType || !canUseInteractiveTerminal) {
      return;
    }
    let terminal: XTerm | null = null;
    let fitAddon: FitAddonType | null = null;
    let isDisposed = false;
    let unlistenOutput: () => void = () => {};
    let unlistenExit: () => void = () => {};
    let detachInput = () => {};
    let resizeObserver: ResizeObserver | null = null;
    let usesAnimationFrame = false;
    let fitScheduleId: number | null = null;
    let canForwardInput = false;
    let sessionExited = false;

    const disableInteractivity = () => {
      canForwardInput = false;
      unlistenOutput();
      unlistenOutput = () => {};
      detachInput();
      detachInput = () => {};
    };

    const handleSessionExit = (event: PaneExitEvent) => {
      if (event.sessionId !== getCurrentSessionId()) {
        return;
      }

      sessionExited = true;
      disableInteractivity();
      unlistenExit();
      unlistenExit = () => {};
      setPaneRuntimeState(workspaceId, paneId, {
        status: 'idle',
        statusReason: event.reason ?? 'Terminal session ended.',
        sessionId: null,
      });
    };

    const fitTerminal = () => {
      if (!terminal || !fitAddon || !container.isConnected || container.clientWidth === 0 || container.clientHeight === 0) {
        return;
      }

      try {
        fitAddon.fit();
      } catch (error) {
        console.warn('[TerminalPane] fit failed.', error);
      }
    };

    const initializeTerminal = async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('xterm'), import('xterm-addon-fit')]);

      if (isDisposed) {
        return;
      }

      terminal = new Terminal({
        convertEol: true,
        cursorBlink: true,
        fontFamily: 'ui-monospace, SFMono-Regular, SF Mono, Consolas, Liberation Mono, monospace',
        fontSize: 12,
        lineHeight: 1.2,
        theme: {
          background: '#020617',
          foreground: '#e2e8f0',
        },
      });
      fitAddon = new FitAddon();
      terminal.loadAddon(fitAddon);
      terminal.open(container);

      usesAnimationFrame = typeof requestAnimationFrame === 'function';
      fitScheduleId = usesAnimationFrame ? requestAnimationFrame(fitTerminal) : window.setTimeout(fitTerminal, 0);
      resizeObserver =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              fitTerminal();
            });

      resizeObserver?.observe(container);
      window.addEventListener('resize', fitTerminal);

      const dataListener = terminal.onData((data) => {
        if (!canForwardInput) {
          return;
        }

        void terminalBridge.writePaneInput(paneId, data);
      });
      detachInput = () => {
        dataListener.dispose();
      };

      const nextUnlisten = await terminalBridge.subscribePaneOutput(paneId, (data) => {
        terminal?.write(data);
      });
      const nextExitUnlisten = await terminalBridge.subscribePaneExit(paneId, handleSessionExit);

      if (isDisposed) {
        nextUnlisten.unlisten();
        nextExitUnlisten.unlisten();
        return;
      }

      unlistenOutput = nextUnlisten.unlisten;
      unlistenExit = nextExitUnlisten.unlisten;

      if (!isTauri()) {
        disableInteractivity();
        unlistenExit();
        unlistenExit = () => {};
        if (getCurrentPane()?.status === 'idle') {
          setPaneRuntimeState(workspaceId, paneId, {
            status: 'idle',
            statusReason: 'Browser preview mode: terminal session bridge is inactive.',
            sessionId: null,
          });
        }

        createPreviewMessage(workspaceId, paneId, shellType).forEach((line) => {
          terminal?.writeln(line);
        });
        return;
      }

      if (nextUnlisten.kind !== 'subscribed') {
        disableInteractivity();
        unlistenExit();
        unlistenExit = () => {};
        setPaneRuntimeState(workspaceId, paneId, {
          status: 'idle',
          statusReason: nextUnlisten.reason,
          sessionId: null,
        });
        return;
      }

      if (nextExitUnlisten.kind !== 'subscribed') {
        disableInteractivity();
        setPaneRuntimeState(workspaceId, paneId, {
          status: 'idle',
          statusReason: nextExitUnlisten.reason,
          sessionId: null,
        });
        return;
      }

      const spawnResult = await terminalBridge.spawnPaneSession(workspaceId, paneId, shellType);
      if (isDisposed) {
        return;
      }

      if (spawnResult.kind === 'connected') {
        canForwardInput = true;
        setPaneRuntimeState(workspaceId, paneId, {
          status: 'running',
          statusReason: null,
          sessionId: spawnResult.sessionId,
        });
        return;
      }

      disableInteractivity();
      setPaneRuntimeState(workspaceId, paneId, {
        status: 'idle',
        statusReason: spawnResult.reason,
        sessionId: null,
      });
    };

    void initializeTerminal();

    return () => {
      isDisposed = true;
      const shouldCloseSession = isTauri() && !sessionExited && !paneExistsInStore();
      unlistenOutput();
      unlistenExit();
      detachInput();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', fitTerminal);

      if (fitScheduleId !== null && usesAnimationFrame && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(fitScheduleId);
      } else if (fitScheduleId !== null) {
        clearTimeout(fitScheduleId);
      }

      if (shouldCloseSession) {
        void terminalBridge.closePaneSession(paneId);
      }

      terminal?.dispose();
    };
  }, [canUseInteractiveTerminal, paneId, setPaneRuntimeState, shellType, workspaceId]);

  if (!shellType) {
    return null;
  }

  if (!canUseInteractiveTerminal) {
    return (
      <div className="flex h-full flex-col justify-center gap-2 bg-[radial-gradient(circle_at_top,rgba(56,189,248,0.08),transparent_30%),linear-gradient(180deg,rgba(10,10,10,0.92),rgba(4,4,5,1))] p-4 font-mono text-[11px] text-zinc-500">
        {createPreviewMessage(workspaceId, paneId, shellType).map((line, index) => (
          <p key={`${paneId}-${index}`}>{line || '\u00A0'}</p>
        ))}
      </div>
    );
  }

  return <div ref={containerRef} className="h-full w-full bg-[#020617]" />;
}
