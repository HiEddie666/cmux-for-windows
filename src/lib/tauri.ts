import * as coreApi from '@tauri-apps/api/core';
import * as eventApi from '@tauri-apps/api/event';
import type { InvokeArgs } from '@tauri-apps/api/core';
import type { UnlistenFn } from '@tauri-apps/api/event';
import type { ControlApiState, PaneStatus, ShellType, WorkspaceState } from '../types';
import type { ControlStateSyncPayload, PersistedFrontendState } from '../store/appStore';

type InvokeFn = <T>(cmd: string, args?: InvokeArgs) => Promise<T>;
type ListenFn = <T>(
  event: string,
  handler: (event: { payload: T }) => void,
) => Promise<UnlistenFn>;

export type TerminalBridgeSpawnResult =
  | { kind: 'connected'; sessionId: string }
  | { kind: 'noop'; reason: string }
  | { kind: 'unavailable'; reason: string };

export interface PaneExitEvent {
  kind: 'closed' | 'exited' | 'failed' | 'disconnected';
  sessionId: string;
  reason?: string;
  exitCode?: number;
}

export type TerminalBridgeSubscription =
  | { kind: 'subscribed'; unlisten: UnlistenFn }
  | { kind: 'noop'; reason: string; unlisten: UnlistenFn }
  | { kind: 'unavailable'; reason: string; unlisten: UnlistenFn };

const CONTROL_STATE_UPDATED_EVENT = 'control-state-updated';
const WORKSPACE_SIDEBAR_SNAPSHOT_EVENT = 'workspace-sidebar-snapshot';
const PANE_STATUS_UPDATED_EVENT = 'pane-status-updated';

interface ControlStateSyncResult {
  applied: boolean;
  state: ControlStateSyncPayload;
}

export interface SidebarSnapshotEvent {
  workspaceId: string;
  snapshot: WorkspaceState['sidebarSnapshot'];
}

export interface AttentionUpdateEvent {
  workspaceId: string;
  paneId: string;
  status: PaneStatus;
  reason?: string;
}

export interface TerminalBridge {
  spawnPaneSession: (
    workspaceId: string,
    paneId: string,
    shellType: ShellType,
  ) => Promise<TerminalBridgeSpawnResult>;
  writePaneInput: (paneId: string, data: string) => Promise<void>;
  closePaneSession: (paneId: string) => Promise<void>;
  subscribePaneOutput: (paneId: string, callback: (data: string) => void) => Promise<TerminalBridgeSubscription>;
  subscribePaneExit: (
    paneId: string,
    callback: (event: PaneExitEvent) => void,
  ) => Promise<TerminalBridgeSubscription>;
}

export async function loadPersistedState(
  invokeImpl: InvokeFn = tauriInvoke,
): Promise<ControlStateSyncPayload | null> {
  if (!coreApi.isTauri() && invokeImpl === tauriInvoke) {
    return null;
  }

  try {
    const state = await invokeImpl<{
      revision?: number;
      controlApi?: ControlApiState;
      activeWorkspaceId?: string | null;
      nextWorkspaceNumber?: number;
      workspaces?: ControlStateSyncPayload['workspaces'];
    }>('load_persisted_state');

    return state
      ? {
          revision: state.revision ?? 0,
          controlApi: state.controlApi ?? {
            status: 'degraded',
            message: 'local control API has not started',
          },
          activeWorkspaceId: state.activeWorkspaceId ?? null,
          nextWorkspaceNumber: state.nextWorkspaceNumber ?? 1,
          workspaces: state.workspaces ?? [],
        }
      : null;
  } catch (error) {
    warnBridgeFailure('loadPersistedState', error);
    return null;
  }
}

export async function subscribeToControlStateUpdates(
  handler: (payload: ControlStateSyncPayload) => void,
  listenImpl: ListenFn = tauriListen,
): Promise<UnlistenFn> {
  if (shouldUseNoopBridge(tauriInvoke, listenImpl)) {
    return noopUnlisten;
  }

  try {
    return await listenImpl<ControlStateSyncPayload>(CONTROL_STATE_UPDATED_EVENT, (event) => {
      handler(event.payload);
    });
  } catch (error) {
    warnBridgeFailure('subscribeToControlStateUpdates', error);
    return noopUnlisten;
  }
}

export async function savePersistedState(
  state: PersistedFrontendState,
  invokeImpl: InvokeFn = tauriInvoke,
): Promise<void> {
  if (!coreApi.isTauri() && invokeImpl === tauriInvoke) {
    return;
  }

  try {
    await invokeImpl('save_persisted_state', { state });
  } catch (error) {
    warnBridgeFailure('savePersistedState', error);
  }
}

export async function subscribeToSidebarSnapshotUpdates(
  handler: (payload: SidebarSnapshotEvent) => void,
  listenImpl: ListenFn = tauriListen,
): Promise<UnlistenFn> {
  if (shouldUseNoopBridge(tauriInvoke, listenImpl)) {
    return noopUnlisten;
  }

  try {
    return await listenImpl<SidebarSnapshotEvent>(WORKSPACE_SIDEBAR_SNAPSHOT_EVENT, (event) => {
      handler(event.payload);
    });
  } catch (error) {
    warnBridgeFailure('subscribeToSidebarSnapshotUpdates', error);
    return noopUnlisten;
  }
}

export async function subscribeToAttentionUpdates(
  handler: (payload: AttentionUpdateEvent) => void,
  listenImpl: ListenFn = tauriListen,
): Promise<UnlistenFn> {
  if (shouldUseNoopBridge(tauriInvoke, listenImpl)) {
    return noopUnlisten;
  }

  try {
    return await listenImpl<AttentionUpdateEvent>(PANE_STATUS_UPDATED_EVENT, (event) => {
      handler(event.payload);
    });
  } catch (error) {
    warnBridgeFailure('subscribeToAttentionUpdates', error);
    return noopUnlisten;
  }
}

export async function syncControlState(
  payload: ControlStateSyncPayload,
  invokeImpl: InvokeFn = tauriInvoke,
): Promise<ControlStateSyncResult | null> {
  if (!coreApi.isTauri() && invokeImpl === tauriInvoke) {
    return null;
  }

  try {
    return await invokeImpl<ControlStateSyncResult>('sync_control_state', { payload });
  } catch (error) {
    warnBridgeFailure('syncControlState', error);
    return null;
  }
}

const noopUnlisten: UnlistenFn = () => undefined;
const noopInvoke: InvokeFn = async () => undefined as never;
const noopListen: ListenFn = async () => noopUnlisten;

const tauriInvoke = ('invoke' in coreApi ? (coreApi as { invoke: InvokeFn }).invoke : noopInvoke) as InvokeFn;
const tauriListen = ('listen' in eventApi ? (eventApi as { listen: ListenFn }).listen : noopListen) as ListenFn;

const shouldUseNoopBridge = (invokeImpl: InvokeFn, listenImpl: ListenFn) =>
  !coreApi.isTauri() && invokeImpl === tauriInvoke && listenImpl === tauriListen;

const BRIDGE_UNAVAILABLE_REASON = 'Terminal backend unavailable until Task 6 lands.';
const BRIDGE_NOOP_REASON = 'Terminal bridge is inactive outside Tauri.';

const warnBridgeFailure = (action: string, error: unknown) => {
  console.warn(`[terminalBridge] ${action} is unavailable.`, error);
};

export function createTerminalBridge(
  invokeImpl: InvokeFn = tauriInvoke,
  listenImpl: ListenFn = tauriListen,
): TerminalBridge {
  return {
    async spawnPaneSession(workspaceId, paneId, shellType) {
      if (shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return { kind: 'noop', reason: BRIDGE_NOOP_REASON };
      }

      try {
        const result = await invokeImpl<{ sessionId: string }>('spawn_pane_session', {
          workspaceId,
          paneId,
          shellType,
        });
        return { kind: 'connected', sessionId: result.sessionId };
      } catch (error) {
        warnBridgeFailure('spawnPaneSession', error);
        return { kind: 'unavailable', reason: BRIDGE_UNAVAILABLE_REASON };
      }
    },
    async writePaneInput(paneId, data) {
      if (shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return;
      }

      try {
        await invokeImpl('write_pane_input', { paneId, data });
      } catch (error) {
        warnBridgeFailure('writePaneInput', error);
      }
    },
    async closePaneSession(paneId) {
      if (shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return;
      }

      try {
        await invokeImpl('close_pane_session', { paneId });
      } catch (error) {
        warnBridgeFailure('closePaneSession', error);
      }
    },
    async subscribePaneOutput(paneId, callback) {
      if (shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return { kind: 'noop', reason: BRIDGE_NOOP_REASON, unlisten: noopUnlisten };
      }

      try {
        const unlisten = await listenImpl<string>(`pane-output:${paneId}`, (event) => {
          callback(event.payload);
        });
        return { kind: 'subscribed', unlisten };
      } catch (error) {
        warnBridgeFailure('subscribePaneOutput', error);
        return { kind: 'unavailable', reason: BRIDGE_UNAVAILABLE_REASON, unlisten: noopUnlisten };
      }
    },
    async subscribePaneExit(paneId, callback) {
      if (shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return { kind: 'noop', reason: BRIDGE_NOOP_REASON, unlisten: noopUnlisten };
      }

      try {
        const unlisten = await listenImpl<PaneExitEvent>(`pane-exit:${paneId}`, (event) => {
          callback(event.payload);
        });
        return { kind: 'subscribed', unlisten };
      } catch (error) {
        warnBridgeFailure('subscribePaneExit', error);
        return { kind: 'unavailable', reason: BRIDGE_UNAVAILABLE_REASON, unlisten: noopUnlisten };
      }
    },
  };
}

export const terminalBridge = createTerminalBridge();
