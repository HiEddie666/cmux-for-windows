import { create, StateCreator } from 'zustand';
import { createStore, StoreApi } from 'zustand/vanilla';
import {
  closePaneNode,
  collectPaneIds,
  createInitialWorkspaceLayout,
  splitPaneNode,
  updateSplitRatio as updateLayoutSplitRatio,
} from '../lib/layoutTree';
import { PaneStatus, ShellType, WorkspaceState } from '../types';

export interface AppStoreState {
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
  hydrateControlState: (payload: ControlStateSyncPayload) => void;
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
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
}

const now = () => new Date().toISOString();

const createId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

const createAppStoreState: StateCreator<AppStoreState> = (set, get) => ({
  workspaces: [],
  activeWorkspaceId: null,
  nextWorkspaceNumber: 1,
  hydrateControlState: (payload) =>
    set({
      workspaces: payload.workspaces,
      activeWorkspaceId: payload.activeWorkspaceId,
      nextWorkspaceNumber: payload.nextWorkspaceNumber,
    }),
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

export const createAppStore = () => createStore<AppStoreState>(createAppStoreState);

export const useAppStore = create<AppStoreState>()(createAppStoreState);

export function getControlStateSyncPayload(state: AppStoreState): ControlStateSyncPayload {
  return {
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
  syncControlState: (payload: ControlStateSyncPayload) => void | Promise<void>;
  subscribeToControlStateUpdates: (
    handler: (payload: ControlStateSyncPayload) => void,
  ) => Promise<() => void>;
}

export async function startControlStateBridge(
  store: Pick<StoreApi<AppStoreState>, 'getState' | 'subscribe'>,
  bridge: ControlStateBridge,
) {
  const persistedState = await bridge.loadPersistedState();
  if (persistedState) {
    store.getState().hydrateControlState(persistedState);
  }

  let applyingRemoteUpdate = false;
  const stopListening = await bridge.subscribeToControlStateUpdates((payload) => {
    applyingRemoteUpdate = true;
    store.getState().hydrateControlState(payload);
    applyingRemoteUpdate = false;
  });
  const stopSyncing = store.subscribe((state) => {
    if (applyingRemoteUpdate) {
      return;
    }

    void bridge.syncControlState(getControlStateSyncPayload(state));
  });

  return () => {
    stopListening();
    stopSyncing();
  };
}
