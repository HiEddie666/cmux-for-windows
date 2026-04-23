import { describe, expect, it, vi } from 'vitest';
import {
  createAppStore,
  startControlStateBridge,
  subscribeControlStateSync,
  type ControlStateSyncPayload,
} from './appStore';

describe('appStore', () => {
  it('creates a workspace with default name and root path', () => {
    const store = createAppStore();
    store.getState().createWorkspace('C:/work/repo');

    expect(store.getState().workspaces).toHaveLength(1);
    expect(store.getState().workspaces[0].name).toBe('Workspace 1');
  });

  it('flags a workspace tab when any pane needs input', () => {
    const store = createAppStore();
    const workspace = store.getState().createWorkspace('C:/work/repo');
    const paneId = workspace.activePaneId;

    store.getState().setPaneStatus(workspace.id, paneId, 'needs_input', 'approve command');

    expect(store.getState().workspaceHasAttention(workspace.id)).toBe(true);
  });

  it('does not switch shell type while a pane session is active', () => {
    const store = createAppStore();
    const workspace = store.getState().createWorkspace('C:/work/repo');
    const paneId = workspace.activePaneId;

    store.getState().setPaneRuntimeState(workspace.id, paneId, {
      status: 'running',
      sessionId: 'session-1',
    });
    store.getState().setPaneShellType(workspace.id, paneId, 'cmd');

    const pane = store.getState().workspaces[0].panes[paneId];
    expect(pane.shellType).toBe('powershell');
    expect(pane.title).toBe('PowerShell');
  });

  it('syncs live control state when a workspace mutation adds a visible pane', () => {
    const store = createAppStore();
    const sync = vi.fn();
    const unsubscribe = subscribeControlStateSync(store, sync);

    sync.mockClear();
    const workspace = store.getState().createWorkspace('C:/work/repo');

    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenLastCalledWith({
      revision: 0,
      controlApi: {
        status: 'degraded',
        message: 'local control API has not started',
      },
      activeWorkspaceId: workspace.id,
      nextWorkspaceNumber: 2,
      workspaces: [
        expect.objectContaining({
          id: workspace.id,
          activePaneId: workspace.activePaneId,
          panes: expect.objectContaining({
            [workspace.activePaneId]: expect.objectContaining({
              id: workspace.activePaneId,
              workspaceId: workspace.id,
            }),
          }),
        }),
      ],
    });

    unsubscribe();
  });

  it('hydrates persisted state before enabling live sync', async () => {
    const store = createAppStore();
    const syncControlState = vi.fn();
    const subscribeToControlStateUpdates = vi.fn().mockResolvedValue(() => undefined);
    let resolvePersistedState: ((value: ControlStateSyncPayload) => void) | undefined;
    const persistedStatePromise = new Promise<ControlStateSyncPayload>((resolve) => {
      resolvePersistedState = resolve;
    });
    const loadPersistedState = vi.fn(() => persistedStatePromise);

    const start = startControlStateBridge(store, {
      loadPersistedState,
      syncControlState,
      subscribeToControlStateUpdates,
    });

    expect(syncControlState).not.toHaveBeenCalled();

    resolvePersistedState?.({
      revision: 1,
      controlApi: {
        status: 'available',
        address: '127.0.0.1:41731',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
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
    });

    const stop = await start;

    expect(store.getState().workspaces).toHaveLength(1);
    expect(store.getState().activeWorkspaceId).toBe('workspace-1');
    expect(syncControlState).not.toHaveBeenCalled();

    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running');

    expect(syncControlState).toHaveBeenCalledTimes(1);

    stop();
  });

  it('cleans up control, sidebar, and attention listeners when the bridge stops', async () => {
    const store = createAppStore();
    const stopControlUpdates = vi.fn();
    const stopSidebarSnapshots = vi.fn();
    const stopAttentionUpdates = vi.fn();

    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => null,
      syncControlState: vi.fn(),
      subscribeToControlStateUpdates: vi.fn().mockResolvedValue(stopControlUpdates),
      subscribeToSidebarSnapshotUpdates: vi.fn().mockResolvedValue(stopSidebarSnapshots),
      subscribeToAttentionUpdates: vi.fn().mockResolvedValue(stopAttentionUpdates),
    });

    stop();

    expect(stopControlUpdates).toHaveBeenCalledTimes(1);
    expect(stopSidebarSnapshots).toHaveBeenCalledTimes(1);
    expect(stopAttentionUpdates).toHaveBeenCalledTimes(1);
  });

  it('reloads control state after subscribing so bootstrap-gap mutations are preserved', async () => {
    const store = createAppStore();
    const syncControlState = vi.fn();
    const subscribeToControlStateUpdates = vi.fn().mockResolvedValue(() => undefined);
    const loadPersistedState = vi
      .fn()
      .mockResolvedValueOnce({
        revision: 1,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: null,
        nextWorkspaceNumber: 1,
        workspaces: [],
      })
      .mockResolvedValueOnce({
        revision: 2,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
      });

    const stop = await startControlStateBridge(store, {
      loadPersistedState,
      syncControlState,
      subscribeToControlStateUpdates,
    });

    expect(loadPersistedState).toHaveBeenCalledTimes(2);
    expect(store.getState().controlStateRevision).toBe(2);
    expect(store.getState().workspaces).toHaveLength(1);
    expect(syncControlState).not.toHaveBeenCalled();

    stop();
  });

  it('applies remote control-state updates without echoing stale state back to the backend', async () => {
    const store = createAppStore();
    const syncControlState = vi.fn();
    let remoteUpdateHandler: ((payload: ControlStateSyncPayload) => void) | undefined;
    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => ({
        revision: 1,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
      }),
      syncControlState,
      subscribeToControlStateUpdates: async (handler) => {
        remoteUpdateHandler = handler;
        return () => undefined;
      },
    });

    syncControlState.mockClear();
    remoteUpdateHandler?.({
      revision: 2,
      controlApi: {
        status: 'available',
        address: '127.0.0.1:41731',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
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
              status: 'needs_input',
              statusReason: 'Approve pending command',
              createdAt: '2026-04-22T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-1',
          sidebarSnapshot: {
            rootPath: 'C:/repo',
            gitDirty: false,
            activePorts: [],
            sessionSummaries: [],
            observationErrors: ['git HEAD is detached'],
            lastObservedAt: '2026-04-22T00:00:01.000Z',
          },
          createdAt: '2026-04-22T00:00:00.000Z',
          updatedAt: '2026-04-22T00:00:01.000Z',
        },
      ],
    });

    expect(store.getState().workspaces[0].panes['pane-1'].status).toBe('needs_input');
    expect(syncControlState).not.toHaveBeenCalled();

    store.getState().setActivePane('workspace-1', 'pane-1');

    expect(syncControlState).toHaveBeenCalledTimes(1);

    stop();
  });

  it('reconciles stale sync responses with newer backend state', async () => {
    const store = createAppStore();
    const syncControlState = vi
      .fn()
      .mockResolvedValueOnce({
        applied: false,
        state: {
          revision: 4,
          controlApi: {
            status: 'available',
            address: '127.0.0.1:41731',
          },
          activeWorkspaceId: 'workspace-1',
          nextWorkspaceNumber: 2,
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
                  status: 'needs_input',
                  statusReason: 'approval required',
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
              updatedAt: '2026-04-22T00:00:03.000Z',
            },
          ],
        },
      });

    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => ({
        revision: 3,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
      }),
      syncControlState,
      subscribeToControlStateUpdates: async () => () => undefined,
    });

    syncControlState.mockClear();
    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running');
    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(1);
    });

    expect(store.getState().controlStateRevision).toBe(4);
    expect(store.getState().workspaces[0].panes['pane-1'].status).toBe('needs_input');

    stop();
  });

  it('preserves later local edits when a stale sync response arrives after another local mutation', async () => {
    const store = createAppStore();
    let resolveFirstSync:
      | ((value: {
          applied: boolean;
          state: ControlStateSyncPayload;
        }) => void)
      | undefined;
    const syncControlState = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstSync = resolve;
          }),
      )
      .mockResolvedValueOnce({
        applied: true,
        state: {
          revision: 3,
          controlApi: {
            status: 'available',
            address: '127.0.0.1:41731',
          },
          activeWorkspaceId: 'workspace-1',
          nextWorkspaceNumber: 2,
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
                  status: 'needs_input',
                  statusReason: 'second edit',
                  createdAt: '2026-04-22T00:00:00.000Z',
                },
              },
              activePaneId: 'pane-1',
              sidebarSnapshot: {
                rootPath: 'C:/repo',
                gitDirty: false,
                activePorts: [],
                sessionSummaries: [
                  {
                    paneId: 'pane-1',
                    shellType: 'powershell',
                    status: 'needs_input',
                    reason: 'second edit',
                  },
                ],
              },
              createdAt: '2026-04-22T00:00:00.000Z',
              updatedAt: '2026-04-22T00:00:02.000Z',
            },
          ],
        },
      });

    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => ({
        revision: 1,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
      }),
      syncControlState,
      subscribeToControlStateUpdates: async () => () => undefined,
    });

    syncControlState.mockClear();
    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running', 'first edit');
    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(1);
    });

    store.getState().setPaneStatus('workspace-1', 'pane-1', 'needs_input', 'second edit');
    resolveFirstSync?.({
      applied: false,
      state: {
        revision: 2,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
            updatedAt: '2026-04-22T00:00:01.000Z',
          },
        ],
      },
    });

    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(2);
    });

    expect(store.getState().workspaces[0].panes['pane-1'].status).toBe('needs_input');
    expect(store.getState().workspaces[0].panes['pane-1'].statusReason).toBe('second edit');
    expect(syncControlState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        revision: 2,
        workspaces: [
          expect.objectContaining({
            panes: expect.objectContaining({
              'pane-1': expect.objectContaining({
                status: 'needs_input',
                statusReason: 'second edit',
              }),
            }),
          }),
        ],
      }),
    );

    stop();
  });

  it('hydrates the backend authoritative workspace payload after a successful sync', async () => {
    const store = createAppStore();
    const syncControlState = vi.fn().mockResolvedValue({
      applied: true,
      state: {
        revision: 2,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
                status: 'running',
                createdAt: '2026-04-22T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-1',
            sidebarSnapshot: {
              rootPath: 'C:/repo',
              gitDirty: true,
              activePorts: [41731],
              sessionSummaries: [
                {
                  paneId: 'pane-1',
                  shellType: 'powershell',
                  status: 'running',
                },
              ],
            },
            createdAt: '2026-04-22T00:00:00.000Z',
            updatedAt: '2026-04-22T00:00:01.000Z',
          },
        ],
      },
    });

    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => ({
        revision: 1,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
      }),
      syncControlState,
      subscribeToControlStateUpdates: async () => () => undefined,
    });

    syncControlState.mockClear();
    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running');

    await vi.waitFor(() => {
      expect(store.getState().controlStateRevision).toBe(2);
    });

    expect(store.getState().workspaces[0].sidebarSnapshot.activePorts).toEqual([41731]);
    expect(store.getState().workspaces[0].sidebarSnapshot.sessionSummaries).toEqual([
      {
        paneId: 'pane-1',
        shellType: 'powershell',
        status: 'running',
      },
    ]);

    stop();
  });

  it('rebases newer local edits over stale authoritative responses without dropping backend focus changes', async () => {
    const store = createAppStore();
    let resolveFirstSync:
      | ((value: {
          applied: boolean;
          state: ControlStateSyncPayload;
        }) => void)
      | undefined;
    const syncControlState = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstSync = resolve;
          }),
      )
      .mockResolvedValueOnce({
        applied: true,
        state: {
          revision: 6,
          controlApi: {
            status: 'available',
            address: '127.0.0.1:41731',
          },
          activeWorkspaceId: 'workspace-2',
          nextWorkspaceNumber: 3,
          workspaces: [
            {
              id: 'workspace-1',
              name: 'Workspace 1',
              rootPath: 'C:/repo-1',
              layoutTree: { kind: 'pane', paneId: 'pane-1' },
              panes: {
                'pane-1': {
                  id: 'pane-1',
                  workspaceId: 'workspace-1',
                  shellType: 'powershell',
                  title: 'PowerShell',
                  status: 'needs_input',
                  statusReason: 'second local edit',
                  createdAt: '2026-04-23T00:00:00.000Z',
                },
              },
              activePaneId: 'pane-1',
              sidebarSnapshot: {
                rootPath: 'C:/repo-1',
                gitDirty: false,
                activePorts: [],
                sessionSummaries: [],
              },
              createdAt: '2026-04-23T00:00:00.000Z',
              updatedAt: '2026-04-23T00:00:02.000Z',
            },
            {
              id: 'workspace-2',
              name: 'Workspace 2',
              rootPath: 'C:/repo-2',
              layoutTree: { kind: 'pane', paneId: 'pane-2' },
              panes: {
                'pane-2': {
                  id: 'pane-2',
                  workspaceId: 'workspace-2',
                  shellType: 'cmd',
                  title: 'CMD',
                  status: 'running',
                  createdAt: '2026-04-23T00:00:00.000Z',
                },
              },
              activePaneId: 'pane-2',
              sidebarSnapshot: {
                rootPath: 'C:/repo-2',
                gitDirty: true,
                activePorts: [3000],
                sessionSummaries: [],
              },
              createdAt: '2026-04-23T00:00:00.000Z',
              updatedAt: '2026-04-23T00:00:02.000Z',
            },
          ],
        },
      });

    const initialState: ControlStateSyncPayload = {
      revision: 4,
      controlApi: {
        status: 'available',
        address: '127.0.0.1:41731',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 3,
      workspaces: [
        {
          id: 'workspace-1',
          name: 'Workspace 1',
          rootPath: 'C:/repo-1',
          layoutTree: { kind: 'pane', paneId: 'pane-1' },
          panes: {
            'pane-1': {
              id: 'pane-1',
              workspaceId: 'workspace-1',
              shellType: 'powershell',
              title: 'PowerShell',
              status: 'idle',
              createdAt: '2026-04-23T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-1',
          sidebarSnapshot: {
            rootPath: 'C:/repo-1',
            gitDirty: false,
            activePorts: [],
            sessionSummaries: [],
          },
          createdAt: '2026-04-23T00:00:00.000Z',
          updatedAt: '2026-04-23T00:00:00.000Z',
        },
        {
          id: 'workspace-2',
          name: 'Workspace 2',
          rootPath: 'C:/repo-2',
          layoutTree: { kind: 'pane', paneId: 'pane-2' },
          panes: {
            'pane-2': {
              id: 'pane-2',
              workspaceId: 'workspace-2',
              shellType: 'cmd',
              title: 'CMD',
              status: 'idle',
              createdAt: '2026-04-23T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-2',
          sidebarSnapshot: {
            rootPath: 'C:/repo-2',
            gitDirty: false,
            activePorts: [],
            sessionSummaries: [],
          },
          createdAt: '2026-04-23T00:00:00.000Z',
          updatedAt: '2026-04-23T00:00:00.000Z',
        },
      ],
    };

    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => initialState,
      syncControlState,
      subscribeToControlStateUpdates: async () => () => undefined,
    });

    syncControlState.mockClear();
    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running', 'first local edit');
    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(1);
    });

    store.getState().setPaneStatus('workspace-1', 'pane-1', 'needs_input', 'second local edit');
    resolveFirstSync?.({
      applied: false,
      state: {
        revision: 5,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-2',
        nextWorkspaceNumber: 3,
        workspaces: [
          {
            id: 'workspace-1',
            name: 'Workspace 1',
            rootPath: 'C:/repo-1',
            layoutTree: { kind: 'pane', paneId: 'pane-1' },
            panes: {
              'pane-1': {
                id: 'pane-1',
                workspaceId: 'workspace-1',
                shellType: 'powershell',
                title: 'PowerShell',
                status: 'idle',
                createdAt: '2026-04-23T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-1',
            sidebarSnapshot: {
              rootPath: 'C:/repo-1',
              gitDirty: false,
              activePorts: [],
              sessionSummaries: [],
            },
            createdAt: '2026-04-23T00:00:00.000Z',
            updatedAt: '2026-04-23T00:00:01.000Z',
          },
          {
            id: 'workspace-2',
            name: 'Workspace 2',
            rootPath: 'C:/repo-2',
            layoutTree: { kind: 'pane', paneId: 'pane-2' },
            panes: {
              'pane-2': {
                id: 'pane-2',
                workspaceId: 'workspace-2',
                shellType: 'cmd',
                title: 'CMD',
                status: 'running',
                createdAt: '2026-04-23T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-2',
            sidebarSnapshot: {
              rootPath: 'C:/repo-2',
              gitDirty: true,
              activePorts: [3000],
              sessionSummaries: [],
            },
            createdAt: '2026-04-23T00:00:00.000Z',
            updatedAt: '2026-04-23T00:00:01.000Z',
          },
        ],
      },
    });

    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(2);
    });

    expect(syncControlState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        revision: 5,
        activeWorkspaceId: 'workspace-2',
        workspaces: [
          expect.objectContaining({
            id: 'workspace-1',
            panes: expect.objectContaining({
              'pane-1': expect.objectContaining({
                status: 'needs_input',
                statusReason: 'second local edit',
              }),
            }),
          }),
          expect.objectContaining({
            id: 'workspace-2',
            panes: expect.objectContaining({
              'pane-2': expect.objectContaining({
                status: 'running',
              }),
            }),
            sidebarSnapshot: expect.objectContaining({
              activePorts: [3000],
            }),
          }),
        ],
      }),
    );

    stop();
  });

  it('rebases newer local edits over applied responses without dropping backend focus changes', async () => {
    const store = createAppStore();
    let resolveFirstSync:
      | ((value: {
          applied: boolean;
          state: ControlStateSyncPayload;
        }) => void)
      | undefined;
    const syncControlState = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstSync = resolve;
          }),
      )
      .mockResolvedValueOnce({
        applied: true,
        state: {
          revision: 7,
          controlApi: {
            status: 'available',
            address: '127.0.0.1:41731',
          },
          activeWorkspaceId: 'workspace-2',
          nextWorkspaceNumber: 3,
          workspaces: [
            {
              id: 'workspace-1',
              name: 'Workspace 1',
              rootPath: 'C:/repo-1',
              layoutTree: { kind: 'pane', paneId: 'pane-1' },
              panes: {
                'pane-1': {
                  id: 'pane-1',
                  workspaceId: 'workspace-1',
                  shellType: 'powershell',
                  title: 'PowerShell',
                  status: 'needs_input',
                  statusReason: 'second local edit',
                  createdAt: '2026-04-23T00:00:00.000Z',
                },
              },
              activePaneId: 'pane-1',
              sidebarSnapshot: {
                rootPath: 'C:/repo-1',
                gitDirty: false,
                activePorts: [],
                sessionSummaries: [
                  {
                    paneId: 'pane-1',
                    shellType: 'powershell',
                    status: 'running',
                  },
                ],
              },
              createdAt: '2026-04-23T00:00:00.000Z',
              updatedAt: '2026-04-23T00:00:03.000Z',
            },
            {
              id: 'workspace-2',
              name: 'Workspace 2',
              rootPath: 'C:/repo-2',
              layoutTree: { kind: 'pane', paneId: 'pane-2' },
              panes: {
                'pane-2': {
                  id: 'pane-2',
                  workspaceId: 'workspace-2',
                  shellType: 'cmd',
                  title: 'CMD',
                  status: 'running',
                  createdAt: '2026-04-23T00:00:00.000Z',
                },
              },
              activePaneId: 'pane-2',
              sidebarSnapshot: {
                rootPath: 'C:/repo-2',
                gitDirty: true,
                activePorts: [3000],
                sessionSummaries: [],
              },
              createdAt: '2026-04-23T00:00:00.000Z',
              updatedAt: '2026-04-23T00:00:03.000Z',
            },
          ],
        },
      });

    const initialState: ControlStateSyncPayload = {
      revision: 5,
      controlApi: {
        status: 'available',
        address: '127.0.0.1:41731',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 3,
      workspaces: [
        {
          id: 'workspace-1',
          name: 'Workspace 1',
          rootPath: 'C:/repo-1',
          layoutTree: { kind: 'pane', paneId: 'pane-1' },
          panes: {
            'pane-1': {
              id: 'pane-1',
              workspaceId: 'workspace-1',
              shellType: 'powershell',
              title: 'PowerShell',
              status: 'idle',
              createdAt: '2026-04-23T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-1',
          sidebarSnapshot: {
            rootPath: 'C:/repo-1',
            gitDirty: false,
            activePorts: [],
            sessionSummaries: [],
          },
          createdAt: '2026-04-23T00:00:00.000Z',
          updatedAt: '2026-04-23T00:00:00.000Z',
        },
        {
          id: 'workspace-2',
          name: 'Workspace 2',
          rootPath: 'C:/repo-2',
          layoutTree: { kind: 'pane', paneId: 'pane-2' },
          panes: {
            'pane-2': {
              id: 'pane-2',
              workspaceId: 'workspace-2',
              shellType: 'cmd',
              title: 'CMD',
              status: 'idle',
              createdAt: '2026-04-23T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-2',
          sidebarSnapshot: {
            rootPath: 'C:/repo-2',
            gitDirty: false,
            activePorts: [],
            sessionSummaries: [],
          },
          createdAt: '2026-04-23T00:00:00.000Z',
          updatedAt: '2026-04-23T00:00:00.000Z',
        },
      ],
    };

    const stop = await startControlStateBridge(store, {
      loadPersistedState: async () => initialState,
      syncControlState,
      subscribeToControlStateUpdates: async () => () => undefined,
    });

    syncControlState.mockClear();
    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running', 'first local edit');
    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(1);
    });

    store.getState().setPaneStatus('workspace-1', 'pane-1', 'needs_input', 'second local edit');
    resolveFirstSync?.({
      applied: true,
      state: {
        revision: 6,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-2',
        nextWorkspaceNumber: 3,
        workspaces: [
          {
            id: 'workspace-1',
            name: 'Workspace 1',
            rootPath: 'C:/repo-1',
            layoutTree: { kind: 'pane', paneId: 'pane-1' },
            panes: {
              'pane-1': {
                id: 'pane-1',
                workspaceId: 'workspace-1',
                shellType: 'powershell',
                title: 'PowerShell',
                status: 'running',
                statusReason: 'first local edit',
                createdAt: '2026-04-23T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-1',
            sidebarSnapshot: {
              rootPath: 'C:/repo-1',
              gitDirty: false,
              activePorts: [],
              sessionSummaries: [
                {
                  paneId: 'pane-1',
                  shellType: 'powershell',
                  status: 'running',
                  reason: 'first local edit',
                },
              ],
            },
            createdAt: '2026-04-23T00:00:00.000Z',
            updatedAt: '2026-04-23T00:00:02.000Z',
          },
          {
            id: 'workspace-2',
            name: 'Workspace 2',
            rootPath: 'C:/repo-2',
            layoutTree: { kind: 'pane', paneId: 'pane-2' },
            panes: {
              'pane-2': {
                id: 'pane-2',
                workspaceId: 'workspace-2',
                shellType: 'cmd',
                title: 'CMD',
                status: 'running',
                createdAt: '2026-04-23T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-2',
            sidebarSnapshot: {
              rootPath: 'C:/repo-2',
              gitDirty: true,
              activePorts: [3000],
              sessionSummaries: [],
            },
            createdAt: '2026-04-23T00:00:00.000Z',
            updatedAt: '2026-04-23T00:00:02.000Z',
          },
        ],
      },
    });

    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(2);
    });

    expect(syncControlState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        revision: 6,
        activeWorkspaceId: 'workspace-2',
        workspaces: [
          expect.objectContaining({
            id: 'workspace-1',
            panes: expect.objectContaining({
              'pane-1': expect.objectContaining({
                status: 'needs_input',
                statusReason: 'second local edit',
              }),
            }),
            sidebarSnapshot: expect.objectContaining({
              sessionSummaries: [
                expect.objectContaining({
                  status: 'running',
                }),
              ],
            }),
          }),
          expect.objectContaining({
            id: 'workspace-2',
            sidebarSnapshot: expect.objectContaining({
              activePorts: [3000],
            }),
          }),
        ],
      }),
    );

    stop();
  });

  it('does not let a save-triggered self-echo overwrite a newer local edit after an accepted sync', async () => {
    const store = createAppStore();
    let remoteUpdateHandler: ((payload: ControlStateSyncPayload) => void) | undefined;
    let resolveSavePersistedState: (() => void) | undefined;
    let emittedSaveEcho = false;
    const savePersistedState = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSavePersistedState = resolve;
        }),
    );
    const syncControlState = vi.fn().mockImplementation(async (payload: ControlStateSyncPayload) => {
      const pane = payload.workspaces[0].panes['pane-1'];

      if (pane.status === 'running') {
        return {
          applied: true,
          state: {
            revision: 2,
            controlApi: {
              status: 'available',
              address: '127.0.0.1:41731',
            },
            activeWorkspaceId: 'workspace-1',
            nextWorkspaceNumber: 2,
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
                    status: 'running',
                    statusReason: 'first local edit',
                    createdAt: '2026-04-23T00:00:00.000Z',
                  },
                },
                activePaneId: 'pane-1',
                sidebarSnapshot: {
                  rootPath: 'C:/repo',
                  gitDirty: false,
                  activePorts: [41731],
                  sessionSummaries: [
                    {
                      paneId: 'pane-1',
                      shellType: 'powershell',
                      status: 'running',
                      reason: 'first local edit',
                    },
                  ],
                },
                createdAt: '2026-04-23T00:00:00.000Z',
                updatedAt: '2026-04-23T00:00:01.000Z',
              },
            ],
          },
        };
      }

      if (pane.status === 'needs_input' && emittedSaveEcho) {
        return {
          applied: false,
          state: {
            revision: 3,
            controlApi: {
              status: 'available',
              address: '127.0.0.1:41731',
            },
            activeWorkspaceId: 'workspace-1',
            nextWorkspaceNumber: 2,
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
                    status: 'running',
                    statusReason: 'first local edit',
                    createdAt: '2026-04-23T00:00:00.000Z',
                  },
                },
                activePaneId: 'pane-1',
                sidebarSnapshot: {
                  rootPath: 'C:/repo',
                  gitDirty: false,
                  activePorts: [41731],
                  sessionSummaries: [
                    {
                      paneId: 'pane-1',
                      shellType: 'powershell',
                      status: 'running',
                      reason: 'first local edit',
                    },
                  ],
                },
                createdAt: '2026-04-23T00:00:00.000Z',
                updatedAt: '2026-04-23T00:00:02.000Z',
              },
            ],
          },
        };
      }

      return {
        applied: true,
        state: {
          revision: 3,
          controlApi: {
            status: 'available',
            address: '127.0.0.1:41731',
          },
          activeWorkspaceId: 'workspace-1',
          nextWorkspaceNumber: 2,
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
                  status: 'needs_input',
                  statusReason: 'second local edit',
                  createdAt: '2026-04-23T00:00:00.000Z',
                },
              },
              activePaneId: 'pane-1',
              sidebarSnapshot: {
                rootPath: 'C:/repo',
                gitDirty: false,
                activePorts: [41731],
                sessionSummaries: [
                  {
                    paneId: 'pane-1',
                    shellType: 'powershell',
                    status: 'needs_input',
                    reason: 'second local edit',
                  },
                ],
              },
              createdAt: '2026-04-23T00:00:00.000Z',
              updatedAt: '2026-04-23T00:00:03.000Z',
            },
          ],
        },
      };
    });

    const bridge = {
      loadPersistedState: async () => ({
        revision: 1,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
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
                createdAt: '2026-04-23T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-1',
            sidebarSnapshot: {
              rootPath: 'C:/repo',
              gitDirty: false,
              activePorts: [],
              sessionSummaries: [],
            },
            createdAt: '2026-04-23T00:00:00.000Z',
            updatedAt: '2026-04-23T00:00:00.000Z',
          },
        ],
      }),
      syncControlState,
      savePersistedState,
      subscribeToControlStateUpdates: async (handler: (payload: ControlStateSyncPayload) => void) => {
        remoteUpdateHandler = handler;
        return () => undefined;
      },
    } as Parameters<typeof startControlStateBridge>[1] & {
      savePersistedState: typeof savePersistedState;
    };

    const stop = await startControlStateBridge(store, bridge);

    syncControlState.mockClear();
    savePersistedState.mockClear();

    store.getState().setPaneStatus('workspace-1', 'pane-1', 'running', 'first local edit');
    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(1);
    });

    store.getState().setPaneStatus('workspace-1', 'pane-1', 'needs_input', 'second local edit');
    emittedSaveEcho = true;
    remoteUpdateHandler?.({
      revision: 3,
      controlApi: {
        status: 'available',
        address: '127.0.0.1:41731',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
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
              status: 'running',
              statusReason: 'first local edit',
              createdAt: '2026-04-23T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-1',
          sidebarSnapshot: {
            rootPath: 'C:/repo',
            gitDirty: false,
            activePorts: [41731],
            sessionSummaries: [
              {
                paneId: 'pane-1',
                shellType: 'powershell',
                status: 'running',
                reason: 'first local edit',
              },
            ],
          },
          createdAt: '2026-04-23T00:00:00.000Z',
          updatedAt: '2026-04-23T00:00:02.000Z',
        },
      ],
    });
    resolveSavePersistedState?.();

    await vi.waitFor(() => {
      expect(syncControlState).toHaveBeenCalledTimes(2);
    });

    expect(savePersistedState).not.toHaveBeenCalled();
    expect(store.getState().controlStateRevision).toBe(3);
    expect(store.getState().workspaces[0].panes['pane-1'].status).toBe('needs_input');
    expect(store.getState().workspaces[0].panes['pane-1'].statusReason).toBe('second local edit');

    stop();
  });
});
