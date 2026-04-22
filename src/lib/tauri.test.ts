import { describe, expect, it, vi } from 'vitest';
import { createTerminalBridge } from './tauri';

describe('createTerminalBridge', () => {
  it('calls invoke with workspace and pane identifiers', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const bridge = createTerminalBridge(invoke as never);

    await bridge.spawnPaneSession('workspace-1', 'pane-1', 'powershell');

    expect(invoke).toHaveBeenCalledWith('spawn_pane_session', {
      workspaceId: 'workspace-1',
      paneId: 'pane-1',
      shellType: 'powershell',
    });
  });
});
