import { describe, expect, it } from 'vitest';
import { createAppStore } from './appStore';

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
});
