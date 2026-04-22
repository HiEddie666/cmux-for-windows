import { describe, expect, it, vi } from 'vitest';
import { createAppStore, subscribeControlStateSync } from './appStore';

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
});
