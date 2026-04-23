import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { isTauriMock, defaultInvokeMock, defaultListenMock } = vi.hoisted(() => ({
  isTauriMock: vi.fn(),
  defaultInvokeMock: vi.fn(),
  defaultListenMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => isTauriMock(),
  invoke: (...args: unknown[]) => defaultInvokeMock(...args),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => defaultListenMock(...args),
}));

import {
  createTerminalBridge,
  loadPersistedState,
  savePersistedState,
  subscribeToAttentionUpdates,
  subscribeToControlStateUpdates,
  subscribeToSidebarSnapshotUpdates,
  syncControlState,
} from './tauri';

describe('createTerminalBridge', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls invoke with workspace and pane identifiers', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi.fn().mockResolvedValue({ sessionId: 'session-1' });
    const bridge = createTerminalBridge(invoke as never, defaultListenMock as never);

    const result = await bridge.spawnPaneSession('workspace-1', 'pane-1', 'powershell');

    expect(invoke).toHaveBeenCalledWith('spawn_pane_session', {
      workspaceId: 'workspace-1',
      paneId: 'pane-1',
      shellType: 'powershell',
    });
    expect(result).toEqual({ kind: 'connected', sessionId: 'session-1' });
  });

  it('returns noop results outside Tauri without invoking backend APIs', async () => {
    isTauriMock.mockReturnValue(false);
    defaultInvokeMock.mockReset();
    defaultListenMock.mockReset();

    const bridge = createTerminalBridge();
    const spawnResult = await bridge.spawnPaneSession('workspace-1', 'pane-1', 'powershell');
    const subscribeResult = await bridge.subscribePaneOutput('pane-1', vi.fn());

    expect(spawnResult).toEqual({
      kind: 'noop',
      reason: 'Terminal bridge is inactive outside Tauri.',
    });
    expect(subscribeResult.kind).toBe('noop');
    expect(defaultInvokeMock).not.toHaveBeenCalled();
    expect(defaultListenMock).not.toHaveBeenCalled();
  });

  it('does not brick later pane spawns after one invoke failure', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error('missing command'))
      .mockResolvedValueOnce({ sessionId: 'session-2' });
    const bridge = createTerminalBridge(invoke as never, defaultListenMock as never);

    const first = await bridge.spawnPaneSession('workspace-1', 'pane-1', 'powershell');
    const second = await bridge.spawnPaneSession('workspace-1', 'pane-2', 'cmd');

    expect(first).toEqual({
      kind: 'unavailable',
      reason: 'Terminal backend unavailable until Task 6 lands.',
    });
    expect(second).toEqual({ kind: 'connected', sessionId: 'session-2' });
    expect(invoke).toHaveBeenNthCalledWith(2, 'spawn_pane_session', {
      workspaceId: 'workspace-1',
      paneId: 'pane-2',
      shellType: 'cmd',
    });
  });

  it('does not block later spawns after a write failure', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi
      .fn()
      .mockRejectedValueOnce(new Error('pipe closed'))
      .mockResolvedValueOnce({ sessionId: 'session-2' });
    const bridge = createTerminalBridge(invoke as never, defaultListenMock as never);

    await bridge.writePaneInput('pane-1', 'dir');
    const spawnResult = await bridge.spawnPaneSession('workspace-1', 'pane-2', 'powershell');

    expect(spawnResult).toEqual({ kind: 'connected', sessionId: 'session-2' });
    expect(invoke).toHaveBeenNthCalledWith(1, 'write_pane_input', {
      paneId: 'pane-1',
      data: 'dir',
    });
    expect(invoke).toHaveBeenNthCalledWith(2, 'spawn_pane_session', {
      workspaceId: 'workspace-1',
      paneId: 'pane-2',
      shellType: 'powershell',
    });
  });

  it('sends explicit close requests for pane sessions', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi.fn().mockResolvedValue(undefined);
    const bridge = createTerminalBridge(invoke as never, defaultListenMock as never);

    await bridge.closePaneSession('pane-1');

    expect(invoke).toHaveBeenCalledWith('close_pane_session', {
      paneId: 'pane-1',
    });
  });

  it('can recover subscriptions after a listen failure', async () => {
    isTauriMock.mockReturnValue(true);
    const nextUnlisten = vi.fn();
    const listen = vi
      .fn()
      .mockRejectedValueOnce(new Error('event missing'))
      .mockResolvedValueOnce(nextUnlisten);
    const bridge = createTerminalBridge(defaultInvokeMock as never, listen as never);

    const first = await bridge.subscribePaneOutput('pane-1', vi.fn());
    const second = await bridge.subscribePaneOutput('pane-2', vi.fn());

    expect(first).toEqual({
      kind: 'unavailable',
      reason: 'Terminal backend unavailable until Task 6 lands.',
      unlisten: expect.any(Function),
    });
    expect(second).toEqual({
      kind: 'subscribed',
      unlisten: nextUnlisten,
    });
    expect(listen).toHaveBeenNthCalledWith(2, 'pane-output:pane-2', expect.any(Function));
  });

  it('subscribes to pane exit events independently from output', async () => {
    isTauriMock.mockReturnValue(true);
    const listen = vi.fn().mockResolvedValue(vi.fn());
    const bridge = createTerminalBridge(defaultInvokeMock as never, listen as never);

    await bridge.subscribePaneExit('pane-1', vi.fn());

    expect(listen).toHaveBeenCalledWith('pane-exit:pane-1', expect.any(Function));
  });

  it('syncs live control state through the dedicated backend command', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi.fn().mockResolvedValue(undefined);

    await syncControlState(
      {
        revision: 3,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
        workspaces: [],
      },
      invoke as never,
    );

    expect(invoke).toHaveBeenCalledWith('sync_control_state', {
      payload: {
        revision: 3,
        controlApi: {
          status: 'available',
          address: '127.0.0.1:41731',
        },
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
        workspaces: [],
      },
    });
  });

  it('loads persisted state for frontend hydration', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi.fn().mockResolvedValue({
      revision: 4,
      controlApi: {
        status: 'degraded',
        message: 'port already in use',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
      workspaces: [],
    });

    const state = await loadPersistedState(invoke as never);

    expect(invoke).toHaveBeenCalledWith('load_persisted_state');
    expect(state).toEqual({
      revision: 4,
      controlApi: {
        status: 'degraded',
        message: 'port already in use',
      },
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
      workspaces: [],
    });
  });

  it('saves persisted workspace state through the dedicated backend command', async () => {
    isTauriMock.mockReturnValue(true);
    const invoke = vi.fn().mockResolvedValue(undefined);

    await savePersistedState(
      {
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
        workspaces: [],
      },
      invoke as never,
    );

    expect(invoke).toHaveBeenCalledWith('save_persisted_state', {
      state: {
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
        workspaces: [],
      },
    });
  });

  it('subscribes to backend control-state update events', async () => {
    isTauriMock.mockReturnValue(true);
    const listen = vi.fn().mockResolvedValue(vi.fn());

    await subscribeToControlStateUpdates(vi.fn(), listen as never);

    expect(listen).toHaveBeenCalledWith('control-state-updated', expect.any(Function));
  });

  it('subscribes to backend sidebar snapshot update events', async () => {
    isTauriMock.mockReturnValue(true);
    const listen = vi.fn().mockResolvedValue(vi.fn());

    await subscribeToSidebarSnapshotUpdates(vi.fn(), listen as never);

    expect(listen).toHaveBeenCalledWith('workspace-sidebar-snapshot', expect.any(Function));
  });

  it('subscribes to backend attention update events', async () => {
    isTauriMock.mockReturnValue(true);
    const listen = vi.fn().mockResolvedValue(vi.fn());

    await subscribeToAttentionUpdates(vi.fn(), listen as never);

    expect(listen).toHaveBeenCalledWith('pane-status-updated', expect.any(Function));
  });
});
