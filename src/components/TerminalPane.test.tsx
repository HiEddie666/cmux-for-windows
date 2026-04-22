import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TerminalPane } from './TerminalPane';
import { useAppStore } from '../store/appStore';

const {
  isTauriMock,
  terminalBridgeMock,
  terminalLoadAddonMock,
  terminalOpenMock,
  terminalDisposeMock,
  terminalWriteMock,
  terminalWritelnMock,
  terminalDataDisposeMock,
  fitMock,
  onDataHandlerRef,
  paneExitHandlerRef,
} = vi.hoisted(() => ({
  isTauriMock: vi.fn(),
  terminalBridgeMock: {
    spawnPaneSession: vi.fn(),
    writePaneInput: vi.fn(),
    closePaneSession: vi.fn(),
    subscribePaneOutput: vi.fn(),
    subscribePaneExit: vi.fn(),
  },
  terminalLoadAddonMock: vi.fn(),
  terminalOpenMock: vi.fn(),
  terminalDisposeMock: vi.fn(),
  terminalWriteMock: vi.fn(),
  terminalWritelnMock: vi.fn(),
  terminalDataDisposeMock: vi.fn(),
  fitMock: vi.fn(),
  onDataHandlerRef: {
    current: null as null | ((data: string) => void),
  },
  paneExitHandlerRef: {
    current: null as null | ((event: { kind: string; reason?: string; sessionId?: string }) => void),
  },
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => isTauriMock(),
}));

vi.mock('../lib/tauri', () => ({
  terminalBridge: terminalBridgeMock,
}));

vi.mock('xterm', () => ({
  Terminal: class {
    loadAddon() {
      terminalLoadAddonMock();
    }
    open() {
      terminalOpenMock();
    }
    onData(handler: (data: string) => void) {
      onDataHandlerRef.current = handler;
      return { dispose: terminalDataDisposeMock };
    }
    write(data: string) {
      terminalWriteMock(data);
    }
    writeln(data: string) {
      terminalWritelnMock(data);
    }
    dispose() {
      terminalDisposeMock();
    }
  },
}));

vi.mock('xterm-addon-fit', () => ({
  FitAddon: class {
    fit() {
      fitMock();
    }
  },
}));

describe('TerminalPane', () => {
  const originalMatchMedia = window.matchMedia;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    isTauriMock.mockReset();
    terminalBridgeMock.spawnPaneSession.mockReset();
    terminalBridgeMock.writePaneInput.mockReset();
    terminalBridgeMock.closePaneSession.mockReset();
    terminalBridgeMock.subscribePaneOutput.mockReset();
    terminalBridgeMock.subscribePaneExit.mockReset();
    terminalLoadAddonMock.mockReset();
    terminalOpenMock.mockReset();
    terminalDisposeMock.mockReset();
    terminalWriteMock.mockReset();
    terminalWritelnMock.mockReset();
    terminalDataDisposeMock.mockReset();
    fitMock.mockReset();
    onDataHandlerRef.current = null;
    paneExitHandlerRef.current = null;
    terminalBridgeMock.subscribePaneOutput.mockResolvedValue({
      kind: 'subscribed',
      unlisten: () => undefined,
    });
    terminalBridgeMock.subscribePaneExit.mockImplementation(async (_paneId, handler) => {
      paneExitHandlerRef.current = handler;
      return {
        kind: 'subscribed',
        unlisten: () => undefined,
      };
    });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });

    class TestResizeObserver {
      observe() {}
      disconnect() {}
    }

    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: TestResizeObserver,
    });

    useAppStore.setState((state) => ({
      ...state,
      workspaces: [
        {
          id: 'workspace-1',
          name: 'Workspace 1',
          rootPath: 'C:/repo',
          layoutTree: { kind: 'pane', paneId: 'pane-1' },
          panes: {
            'pane-1': {
              id: 'pane-1',
              workspaceId: 'workspace-1',
              shellType: 'powershell',
              title: 'PowerShell',
              status: 'idle',
              createdAt: '2026-04-22T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-1',
          sidebarSnapshot: {
            rootPath: 'C:/repo',
            gitDirty: false,
            activePorts: [],
            sessionSummaries: [],
          },
          createdAt: '2026-04-22T00:00:00.000Z',
          updatedAt: '2026-04-22T00:00:00.000Z',
        },
      ],
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
    }));
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: originalMatchMedia,
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: originalResizeObserver,
    });
  });

  it('marks the pane running when an interactive terminal session starts', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({ kind: 'connected', sessionId: 'session-1' });

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
      expect(pane.status).toBe('running');
      expect(pane.statusReason).toBeUndefined();
      expect(pane.sessionId).toBe('session-1');
    });
  });

  it('records an idle reason when the backend bridge is unavailable', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({
      kind: 'unavailable',
      reason: 'Terminal backend unavailable until Task 6 lands.',
    });

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
      expect(pane.status).toBe('idle');
      expect(pane.statusReason).toBe('Terminal backend unavailable until Task 6 lands.');
    });
  });

  it('can recover a pane from needs_input to running when the session connects', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({ kind: 'connected', sessionId: 'session-1' });
    useAppStore.getState().setPaneStatus('workspace-1', 'pane-1', 'needs_input', 'Approve pending command');

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
      expect(pane.status).toBe('running');
      expect(pane.statusReason).toBeUndefined();
    });
  });

  it('cleans up listeners and terminal resources on unmount', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({ kind: 'connected', sessionId: 'session-1' });
    const unlisten = vi.fn();
    terminalBridgeMock.subscribePaneOutput.mockResolvedValue({
      kind: 'subscribed',
      unlisten,
    });

    const { unmount } = render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      expect(terminalLoadAddonMock).toHaveBeenCalledTimes(1);
      expect(terminalOpenMock).toHaveBeenCalledTimes(1);
    });

    unmount();

    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(terminalDataDisposeMock).toHaveBeenCalledTimes(1);
    expect(terminalDisposeMock).toHaveBeenCalledTimes(1);
  });

  it('does not mark the pane running before spawn confirms a connection', async () => {
    isTauriMock.mockReturnValue(true);
    const spawnPromise = new Promise<never>(() => undefined);
    terminalBridgeMock.spawnPaneSession.mockReturnValue(spawnPromise);

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      expect(terminalLoadAddonMock).toHaveBeenCalledTimes(1);
      expect(terminalBridgeMock.spawnPaneSession).toHaveBeenCalledTimes(1);
    });

    const paneBeforeConnect = useAppStore.getState().workspaces[0].panes['pane-1'];
    expect(paneBeforeConnect.status).toBe('idle');
    expect(paneBeforeConnect.statusReason).toBeUndefined();
  });

  it('detaches input forwarding when spawn is not interactive', async () => {
    isTauriMock.mockReturnValue(true);
    const unlisten = vi.fn();
    terminalBridgeMock.subscribePaneOutput.mockResolvedValue({
      kind: 'subscribed',
      unlisten,
    });
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({
      kind: 'noop',
      reason: 'Terminal bridge is inactive outside Tauri.',
    });

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
      expect(pane.status).toBe('idle');
      expect(pane.statusReason).toBe('Terminal bridge is inactive outside Tauri.');
    });

    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(terminalDataDisposeMock).toHaveBeenCalledTimes(1);

    onDataHandlerRef.current?.('echo test');

    expect(terminalBridgeMock.writePaneInput).not.toHaveBeenCalled();
  });

  it('marks the pane idle when the backend reports that the session exited', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({ kind: 'connected', sessionId: 'session-1' });

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      expect(useAppStore.getState().workspaces[0].panes['pane-1'].status).toBe('running');
    });

    paneExitHandlerRef.current?.({
      kind: 'exited',
      reason: 'Shell exited',
      sessionId: 'session-1',
    });

    await waitFor(() => {
      const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
      expect(pane.status).toBe('idle');
      expect(pane.statusReason).toBe('Shell exited');
      expect(pane.sessionId).toBeUndefined();
    });
  });

  it('requests backend teardown only when the pane has been removed from store', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({ kind: 'connected', sessionId: 'session-1' });

    const mounted = render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      expect(terminalBridgeMock.spawnPaneSession).toHaveBeenCalledTimes(1);
    });

    mounted.unmount();

    expect(terminalBridgeMock.closePaneSession).not.toHaveBeenCalled();

    const removed = render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      expect(terminalBridgeMock.spawnPaneSession).toHaveBeenCalledTimes(2);
    });

    useAppStore.setState((state) => ({
      ...state,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== 'workspace-1'
          ? workspace
          : {
              ...workspace,
              panes: {},
            },
      ),
    }));

    removed.unmount();

    expect(terminalBridgeMock.closePaneSession).toHaveBeenCalledWith('pane-1');
  });

  it('ignores exit events from stale sessions', async () => {
    isTauriMock.mockReturnValue(true);
    terminalBridgeMock.spawnPaneSession.mockResolvedValue({ kind: 'connected', sessionId: 'session-2' });

    render(<TerminalPane workspaceId="workspace-1" paneId="pane-1" />);

    await waitFor(() => {
      const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
      expect(pane.status).toBe('running');
      expect(pane.sessionId).toBe('session-2');
    });

    paneExitHandlerRef.current?.({
      kind: 'exited',
      reason: 'Old shell exited',
      sessionId: 'session-1',
    });

    const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
    expect(pane.status).toBe('running');
    expect(pane.statusReason).toBeUndefined();
    expect(pane.sessionId).toBe('session-2');
  });
});
