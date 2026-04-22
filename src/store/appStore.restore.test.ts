import { describe, expect, it } from 'vitest';
import { createAppStore } from './appStore';

describe('appStore restore', () => {
  it('restores open workspaces and active workspace id from persisted state', () => {
    const store = createAppStore({
      persistedState: {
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
                createdAt: '2026-04-20T00:00:00.000Z',
              },
            },
            activePaneId: 'pane-1',
            sidebarSnapshot: {
              rootPath: 'C:/repo',
              gitDirty: false,
              activePorts: [],
              sessionSummaries: [],
            },
            createdAt: '2026-04-20T00:00:00.000Z',
            updatedAt: '2026-04-20T00:00:00.000Z',
          },
        ],
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
      },
    });

    expect(store.getState().activeWorkspaceId).toBe('workspace-1');
    expect(store.getState().workspaces).toHaveLength(1);
    expect(store.getState().workspaces[0].id).toBe('workspace-1');
  });
});
