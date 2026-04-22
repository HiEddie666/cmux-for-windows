import { create, StateCreator } from 'zustand';
import { createStore, StoreApi } from 'zustand/vanilla';
import {
  closePaneNode,
  collectPaneIds,
  createInitialWorkspaceLayout,
  splitPaneNode,
  updateSplitRatio as updateLayoutSplitRatio,
} from '../lib/layoutTree';
import * as tauriBridge from '../lib/tauri';
import type { AttentionUpdateEvent, SidebarSnapshotEvent } from '../lib/tauri';
import { ControlApiState, PaneStatus, ShellType, WorkspaceState } from '../types';

export interface AppStoreState {
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
  controlStateRevision: number;
  controlApi: ControlApiState;
  hydrateControlState: (payload: ControlStateSyncPayload) => void;
  reconcileControlStateMeta: (payload: ControlStateSyncPayload) => void;
  createWorkspace: (rootPath: string) => WorkspaceState;
  setActiveWorkspace: (workspaceId: string) => void;
  setActivePane: (workspaceId: string, paneId: string) => void;
  setPaneShellType: (workspaceId: string, paneId: string, shellType: ShellType) => void;
  setPaneStatus: (workspaceId: string, paneId: string, status: PaneStatus, reason?: string) => void;
  setPaneRuntimeState: (
    workspaceId: string,
    paneId: string,
    runtime: {
      status?: PaneStatus;
      statusReason?: string | null;
      sessionId?: string | null;
    },
  ) => void;
  splitPane: (workspaceId: string, paneId: string, direction: 'horizontal' | 'vertical') => void;
  closePane: (workspaceId: string, paneId: string) => void;
  updateSplitRatio: (workspaceId: string, splitId: string, ratio: number) => void;
  updateSidebarSnapshot: (workspaceId: string, snapshot: WorkspaceState['sidebarSnapshot']) => void;
  focusNextPane: (workspaceId: string) => void;
  focusNextWorkspace: () => void;
  focusPreviousWorkspace: () => void;
  workspaceHasAttention: (workspaceId: string) => boolean;
}

export interface ControlStateSyncPayload {
  revision: number;
  controlApi: ControlApiState;
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
}

export interface PersistedFrontendState {
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
}

interface AppStoreBootstrapOptions {
  persistedState?: PersistedFrontendState;
}

const now = () => new Date().toISOString();

const createId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

const getPersistedFrontendState = (
  state: Pick<AppStoreState, 'workspaces' | 'activeWorkspaceId' | 'nextWorkspaceNumber'>,
): PersistedFrontendState => ({
  workspaces: state.workspaces,
  activeWorkspaceId: state.activeWorkspaceId,
  nextWorkspaceNumber: state.nextWorkspaceNumber,
});

const createAppStoreState =
  (options?: AppStoreBootstrapOptions): StateCreator<AppStoreState> =>
  (set, get) => ({
    workspaces: options?.persistedState?.workspaces ?? [],
    activeWorkspaceId: options?.persistedState?.activeWorkspaceId ?? null,
    nextWorkspaceNumber: options?.persistedState?.nextWorkspaceNumber ?? 1,
  controlStateRevision: 0,
  controlApi: {
    status: 'degraded',
    message: 'local control API has not started',
  },
  hydrateControlState: (payload) =>
    set({
      controlStateRevision: payload.revision,
      controlApi: payload.controlApi,
      workspaces: payload.workspaces,
      activeWorkspaceId: payload.activeWorkspaceId,
      nextWorkspaceNumber: payload.nextWorkspaceNumber,
    }),
  reconcileControlStateMeta: (payload) =>
    set((state) => ({
      controlStateRevision: Math.max(state.controlStateRevision, payload.revision),
      controlApi: payload.controlApi,
    })),
  createWorkspace: (rootPath) => {
    const createdAt = now();
    const paneId = createId('pane');
    const workspaceId = createId('workspace');
    const workspace: WorkspaceState = {
      id: workspaceId,
      name: `Workspace ${get().nextWorkspaceNumber}`,
      rootPath,
      layoutTree: createInitialWorkspaceLayout(paneId),
      panes: {
        [paneId]: {
          id: paneId,
          workspaceId,
          shellType: 'powershell',
          title: 'PowerShell',
          status: 'idle',
          createdAt,
        },
      },
      activePaneId: paneId,
      sidebarSnapshot: {
        rootPath,
        gitDirty: false,
        activePorts: [],
        sessionSummaries: [],
        observationErrors: [],
      },
      createdAt,
      updatedAt: createdAt,
    };

    set((state) => ({
      workspaces: [...state.workspaces, workspace],
      activeWorkspaceId: workspace.id,
      nextWorkspaceNumber: state.nextWorkspaceNumber + 1,
    }));

    return workspace;
  },
  setActiveWorkspace: (workspaceId) => set({ activeWorkspaceId: workspaceId }),
  setActivePane: (workspaceId, paneId) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === workspaceId ? { ...workspace, activePaneId: paneId, updatedAt: now() } : workspace,
      ),
    })),
  setPaneShellType: (workspaceId, paneId, shellType) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== workspaceId ||
        !workspace.panes[paneId] ||
        workspace.panes[paneId].sessionId ||
        workspace.panes[paneId].status === 'running' ||
        workspace.panes[paneId].status === 'needs_input'
          ? workspace
          : {
              ...workspace,
              panes: {
                ...workspace.panes,
                [paneId]: {
                  ...workspace.panes[paneId],
                  shellType,
                  title: shellType === 'cmd' ? 'CMD' : 'PowerShell',
                },
              },
              updatedAt: now(),
            },
      ),
    })),
  setPaneStatus: (workspaceId, paneId, status, reason) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== workspaceId || !workspace.panes[paneId]
          ? workspace
          : {
              ...workspace,
              panes: {
                ...workspace.panes,
                [paneId]: {
                  ...workspace.panes[paneId],
                  status,
                  statusReason: reason,
                },
              },
              updatedAt: now(),
            },
      ),
    })),
  setPaneRuntimeState: (workspaceId, paneId, runtime) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) => {
        if (workspace.id !== workspaceId || !workspace.panes[paneId]) {
          return workspace;
        }

        const nextPane = {
          ...workspace.panes[paneId],
          ...('status' in runtime ? { status: runtime.status } : {}),
          ...('statusReason' in runtime ? { statusReason: runtime.statusReason ?? undefined } : {}),
          ...('sessionId' in runtime ? { sessionId: runtime.sessionId ?? undefined } : {}),
        };

        return {
          ...workspace,
          panes: {
            ...workspace.panes,
            [paneId]: nextPane,
          },
          updatedAt: now(),
        };
      }),
    })),
  splitPane: (workspaceId, paneId, direction) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) => {
        if (workspace.id !== workspaceId || !workspace.panes[paneId]) return workspace;

        const createdAt = now();
        const newPaneId = createId('pane');

        return {
          ...workspace,
          layoutTree: splitPaneNode(workspace.layoutTree, paneId, direction, newPaneId),
          panes: {
            ...workspace.panes,
            [newPaneId]: {
              id: newPaneId,
              workspaceId,
              shellType: 'powershell',
              title: 'PowerShell',
              status: 'idle',
              createdAt,
            },
          },
          activePaneId: newPaneId,
          updatedAt: createdAt,
        };
      }),
    })),
  closePane: (workspaceId, paneId) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) => {
        if (workspace.id !== workspaceId || !workspace.panes[paneId]) return workspace;

        const nextLayout = closePaneNode(workspace.layoutTree, paneId);
        const remainingPaneIds = collectPaneIds(nextLayout);
        const nextPanes = Object.fromEntries(
          Object.entries(workspace.panes).filter(([id]) => remainingPaneIds.includes(id)),
        );

        return {
          ...workspace,
          layoutTree: nextLayout,
          panes: nextPanes,
          activePaneId: remainingPaneIds[0],
          updatedAt: now(),
        };
      }),
    })),
  updateSplitRatio: (workspaceId, splitId, ratio) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== workspaceId
          ? workspace
          : {
              ...workspace,
              layoutTree: updateLayoutSplitRatio(workspace.layoutTree, splitId, ratio),
              updatedAt: now(),
            },
      ),
    })),
  updateSidebarSnapshot: (workspaceId, snapshot) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== workspaceId ? workspace : { ...workspace, sidebarSnapshot: snapshot, updatedAt: now() },
      ),
    })),
  focusNextPane: (workspaceId) =>
    set((state) => ({
      workspaces: state.workspaces.map((workspace) => {
        if (workspace.id !== workspaceId) return workspace;

        const paneIds = collectPaneIds(workspace.layoutTree);
        const currentIndex = paneIds.indexOf(workspace.activePaneId);
        const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % paneIds.length;

        return { ...workspace, activePaneId: paneIds[nextIndex], updatedAt: now() };
      }),
    })),
  focusNextWorkspace: () =>
    set((state) => {
      if (!state.workspaces.length || !state.activeWorkspaceId) return state;

      const currentIndex = state.workspaces.findIndex((workspace) => workspace.id === state.activeWorkspaceId);
      const nextIndex = (currentIndex + 1) % state.workspaces.length;

      return { activeWorkspaceId: state.workspaces[nextIndex].id };
    }),
  focusPreviousWorkspace: () =>
    set((state) => {
      if (!state.workspaces.length || !state.activeWorkspaceId) return state;

      const currentIndex = state.workspaces.findIndex((workspace) => workspace.id === state.activeWorkspaceId);
      const nextIndex = (currentIndex - 1 + state.workspaces.length) % state.workspaces.length;

      return { activeWorkspaceId: state.workspaces[nextIndex].id };
    }),
  workspaceHasAttention: (workspaceId) => {
    const workspace = get().workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return false;

    return Object.values(workspace.panes).some((pane) => pane.status === 'needs_input');
  },
});

export const createAppStore = (options?: AppStoreBootstrapOptions) =>
  createStore<AppStoreState>(createAppStoreState(options));

export const useAppStore = create<AppStoreState>()(createAppStoreState());

export function getControlStateSyncPayload(state: AppStoreState): ControlStateSyncPayload {
  return {
    revision: state.controlStateRevision,
    controlApi: state.controlApi,
    workspaces: state.workspaces,
    activeWorkspaceId: state.activeWorkspaceId,
    nextWorkspaceNumber: state.nextWorkspaceNumber,
  };
}

export function subscribeControlStateSync(
  store: Pick<StoreApi<AppStoreState>, 'getState' | 'subscribe'>,
  sync: (payload: ControlStateSyncPayload) => void | Promise<void>,
) {
  const pushSnapshot = () => sync(getControlStateSyncPayload(store.getState()));
  void pushSnapshot();

  return store.subscribe(() => {
    void pushSnapshot();
  });
}

interface ControlStateBridge {
  loadPersistedState: () => Promise<ControlStateSyncPayload | null>;
  syncControlState: (payload: ControlStateSyncPayload) => Promise<ControlStateSyncResult | null>;
  subscribeToControlStateUpdates: (
    handler: (payload: ControlStateSyncPayload) => void,
  ) => Promise<() => void>;
  savePersistedState?: (state: PersistedFrontendState) => Promise<void>;
  subscribeToSidebarSnapshotUpdates?: (
    handler: (payload: SidebarSnapshotEvent) => void,
  ) => Promise<() => void>;
  subscribeToAttentionUpdates?: (
    handler: (payload: AttentionUpdateEvent) => void,
  ) => Promise<() => void>;
}

interface ControlStateSyncResult {
  applied: boolean;
  state: ControlStateSyncPayload;
}

const noopUnlisten = () => undefined;
const noopPersistedStateSave = async () => undefined;
const noopEventSubscription = async () => noopUnlisten;
const resolveOptionalBridgeMethod = <T>(key: string, fallback: T): T => {
  try {
    return (((tauriBridge as unknown) as Record<string, T | undefined>)[key] ?? fallback) as T;
  } catch {
    return fallback;
  }
};

const stableStringify = (value: unknown): string => JSON.stringify(value);
const sameValue = (left: unknown, right: unknown) => stableStringify(left) === stableStringify(right);

function rebasePaneRecord(basePane: WorkspaceState['panes'][string], localPane: WorkspaceState['panes'][string], authoritativePane?: WorkspaceState['panes'][string]) {
  const pane = authoritativePane ?? basePane ?? localPane;

  return {
    ...pane,
    shellType: !basePane || !sameValue(basePane.shellType, localPane.shellType) ? localPane.shellType : pane.shellType,
    title: !basePane || !sameValue(basePane.title, localPane.title) ? localPane.title : pane.title,
    status: !basePane || !sameValue(basePane.status, localPane.status) ? localPane.status : pane.status,
    statusReason:
      !basePane || !sameValue(basePane.statusReason, localPane.statusReason)
        ? localPane.statusReason
        : pane.statusReason,
    sessionId:
      !basePane || !sameValue(basePane.sessionId, localPane.sessionId) ? localPane.sessionId : pane.sessionId,
    cwd: !basePane || !sameValue(basePane.cwd, localPane.cwd) ? localPane.cwd : pane.cwd,
  };
}

function rebaseWorkspace(
  baseWorkspace: WorkspaceState | undefined,
  localWorkspace: WorkspaceState,
  authoritativeWorkspace?: WorkspaceState,
): WorkspaceState {
  if (!baseWorkspace) {
    return localWorkspace;
  }

  const panes = new Map<string, WorkspaceState['panes'][string]>();
  const localPaneIds = Object.keys(localWorkspace.panes);
  const authoritativePaneIds = authoritativeWorkspace ? Object.keys(authoritativeWorkspace.panes) : [];
  const paneOrder = [
    ...authoritativePaneIds,
    ...localPaneIds.filter((paneId) => !authoritativePaneIds.includes(paneId)),
  ];

  for (const paneId of paneOrder) {
    const localPane = localWorkspace.panes[paneId];
    const basePane = baseWorkspace.panes[paneId];
    const authoritativePane = authoritativeWorkspace?.panes[paneId];

    if (!localPane) {
      if (!basePane && authoritativePane) {
        panes.set(paneId, authoritativePane);
      }
      continue;
    }

    panes.set(paneId, rebasePaneRecord(basePane, localPane, authoritativePane));
  }

  for (const paneId of localPaneIds) {
    if (!panes.has(paneId)) {
      panes.set(paneId, localWorkspace.panes[paneId]);
    }
  }

  return {
    ...(authoritativeWorkspace ?? baseWorkspace),
    id: localWorkspace.id,
    name: !sameValue(baseWorkspace.name, localWorkspace.name) ? localWorkspace.name : authoritativeWorkspace?.name ?? baseWorkspace.name,
    rootPath:
      !sameValue(baseWorkspace.rootPath, localWorkspace.rootPath)
        ? localWorkspace.rootPath
        : authoritativeWorkspace?.rootPath ?? baseWorkspace.rootPath,
    layoutTree:
      !sameValue(baseWorkspace.layoutTree, localWorkspace.layoutTree)
        ? localWorkspace.layoutTree
        : authoritativeWorkspace?.layoutTree ?? baseWorkspace.layoutTree,
    panes: Object.fromEntries(panes),
    activePaneId:
      !sameValue(baseWorkspace.activePaneId, localWorkspace.activePaneId)
        ? localWorkspace.activePaneId
        : authoritativeWorkspace?.activePaneId ?? baseWorkspace.activePaneId,
    sidebarSnapshot:
      !sameValue(baseWorkspace.sidebarSnapshot, localWorkspace.sidebarSnapshot)
        ? localWorkspace.sidebarSnapshot
        : authoritativeWorkspace?.sidebarSnapshot ?? baseWorkspace.sidebarSnapshot,
    createdAt: authoritativeWorkspace?.createdAt ?? baseWorkspace.createdAt,
    updatedAt:
      !sameValue(baseWorkspace.updatedAt, localWorkspace.updatedAt)
        ? localWorkspace.updatedAt
        : authoritativeWorkspace?.updatedAt ?? baseWorkspace.updatedAt,
  };
}

function rebaseControlState(
  base: ControlStateSyncPayload,
  local: ControlStateSyncPayload,
  authoritative: ControlStateSyncPayload,
): ControlStateSyncPayload {
  const baseWorkspaces = new Map(base.workspaces.map((workspace) => [workspace.id, workspace]));
  const localWorkspaces = new Map(local.workspaces.map((workspace) => [workspace.id, workspace]));
  const authoritativeWorkspaces = new Map(authoritative.workspaces.map((workspace) => [workspace.id, workspace]));
  const workspaceOrder = [
    ...authoritative.workspaces.map((workspace) => workspace.id),
    ...local.workspaces.map((workspace) => workspace.id).filter((workspaceId) => !authoritativeWorkspaces.has(workspaceId)),
  ];
  const workspaces: WorkspaceState[] = [];

  for (const workspaceId of workspaceOrder) {
    const localWorkspace = localWorkspaces.get(workspaceId);
    const baseWorkspace = baseWorkspaces.get(workspaceId);
    const authoritativeWorkspace = authoritativeWorkspaces.get(workspaceId);

    if (!localWorkspace) {
      if (!baseWorkspace && authoritativeWorkspace) {
        workspaces.push(authoritativeWorkspace);
      }
      continue;
    }

    workspaces.push(rebaseWorkspace(baseWorkspace, localWorkspace, authoritativeWorkspace));
  }

  for (const workspace of local.workspaces) {
    if (!workspaceOrder.includes(workspace.id)) {
      workspaces.push(workspace);
    }
  }

  return {
    revision: authoritative.revision,
    controlApi: authoritative.controlApi,
    workspaces,
    activeWorkspaceId:
      !sameValue(base.activeWorkspaceId, local.activeWorkspaceId)
        ? local.activeWorkspaceId
        : authoritative.activeWorkspaceId,
    nextWorkspaceNumber:
      !sameValue(base.nextWorkspaceNumber, local.nextWorkspaceNumber)
        ? local.nextWorkspaceNumber
        : authoritative.nextWorkspaceNumber,
  };
}

export async function startControlStateBridge(
  store: Pick<StoreApi<AppStoreState>, 'getState' | 'subscribe'>,
  bridge: Pick<
    ControlStateBridge,
    'loadPersistedState' | 'syncControlState' | 'subscribeToControlStateUpdates'
  > &
    Partial<ControlStateBridge>,
) {
  const resolvedBridge: Required<ControlStateBridge> = {
    loadPersistedState: bridge.loadPersistedState ?? tauriBridge.loadPersistedState,
    syncControlState: bridge.syncControlState ?? tauriBridge.syncControlState,
    subscribeToControlStateUpdates:
      bridge.subscribeToControlStateUpdates ?? tauriBridge.subscribeToControlStateUpdates,
    savePersistedState:
      bridge.savePersistedState ??
      resolveOptionalBridgeMethod('savePersistedState', noopPersistedStateSave),
    subscribeToSidebarSnapshotUpdates:
      bridge.subscribeToSidebarSnapshotUpdates ??
      resolveOptionalBridgeMethod('subscribeToSidebarSnapshotUpdates', noopEventSubscription) ??
      noopEventSubscription,
    subscribeToAttentionUpdates:
      bridge.subscribeToAttentionUpdates ??
      resolveOptionalBridgeMethod('subscribeToAttentionUpdates', noopEventSubscription) ??
      noopEventSubscription,
  };
  let applyingRemoteUpdate = false;
  let syncQueued = false;
  let syncInFlight = false;
  let stopped = false;
  let latestLocalMutation = 0;
  let pendingLocalMutation = 0;
  let pendingLocalPayload: ControlStateSyncPayload | null = null;
  let pendingLocalBasePayload: ControlStateSyncPayload | null = null;
  let authoritativePayload: ControlStateSyncPayload | null = null;
  const applyRemoteMutation = (apply: () => void) => {
    applyingRemoteUpdate = true;
    apply();
    applyingRemoteUpdate = false;
  };
  const applyRemotePayload = (payload: ControlStateSyncPayload) => {
    authoritativePayload = payload;
    applyRemoteMutation(() => {
      store.getState().hydrateControlState(payload);
    });
  };

  const persistedState = await resolvedBridge.loadPersistedState();
  if (persistedState) {
    applyRemotePayload(persistedState);
  }

  const stopListening = await resolvedBridge.subscribeToControlStateUpdates((payload) => {
    applyRemotePayload(payload);
  });

  const stopSidebarSnapshotSync = await resolvedBridge.subscribeToSidebarSnapshotUpdates((payload) => {
    applyRemoteMutation(() => {
      store.getState().updateSidebarSnapshot(payload.workspaceId, payload.snapshot);
    });
  });

  const stopAttentionSync = await resolvedBridge.subscribeToAttentionUpdates((payload) => {
    applyRemoteMutation(() => {
      store.getState().setPaneStatus(payload.workspaceId, payload.paneId, payload.status, payload.reason);
    });
  });

  const latestPersistedState = await resolvedBridge.loadPersistedState();
  if (latestPersistedState && latestPersistedState.revision > store.getState().controlStateRevision) {
    applyRemotePayload(latestPersistedState);
  }

  const flushSync = async () => {
    if (stopped || applyingRemoteUpdate || syncInFlight || !syncQueued) {
      return;
    }

    const payload = pendingLocalPayload;
    if (!payload) {
      syncQueued = false;
      return;
    }

    syncQueued = false;
    syncInFlight = true;
    const inFlightMutation = pendingLocalMutation;
    const result = await resolvedBridge.syncControlState(payload);
    if (result) {
      if (result.applied) {
        if (pendingLocalMutation === inFlightMutation) {
          pendingLocalPayload = null;
          pendingLocalBasePayload = null;
          applyRemotePayload(result.state);
          await resolvedBridge.savePersistedState(getPersistedFrontendState(result.state));
        } else if (pendingLocalPayload) {
          const rebasedPayload = rebaseControlState(payload, pendingLocalPayload, result.state);
          authoritativePayload = result.state;
          pendingLocalBasePayload = result.state;
          pendingLocalPayload = rebasedPayload;
          applyRemoteMutation(() => {
            store.getState().hydrateControlState(rebasedPayload);
          });
          syncQueued = true;
        }
      } else {
        if (pendingLocalMutation === inFlightMutation) {
          pendingLocalPayload = null;
          pendingLocalBasePayload = null;
          applyRemotePayload(result.state);
        } else {
          const basePayload = pendingLocalBasePayload ?? payload;
          const rebasedPayload = rebaseControlState(basePayload, pendingLocalPayload ?? payload, result.state);
          authoritativePayload = result.state;
          pendingLocalBasePayload = result.state;
          pendingLocalPayload = rebasedPayload;
          applyRemoteMutation(() => {
            store.getState().hydrateControlState(rebasedPayload);
          });
          syncQueued = true;
        }
      }
    }
    syncInFlight = false;

    if (syncQueued) {
      void flushSync();
    }
  };

  const stopSyncing = store.subscribe(() => {
    if (applyingRemoteUpdate) {
      return;
    }

    latestLocalMutation += 1;
    pendingLocalMutation = latestLocalMutation;
    if (!pendingLocalPayload) {
      pendingLocalBasePayload = authoritativePayload ?? getControlStateSyncPayload(store.getState());
    }
    pendingLocalPayload = getControlStateSyncPayload(store.getState());
    syncQueued = true;
    void flushSync();
  });

  return () => {
    stopped = true;
    stopListening();
    stopSidebarSnapshotSync();
    stopAttentionSync();
    stopSyncing();
  };
}
