import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useAppStore } from '../store/appStore';

const { openMock, isTauriMock, loadPersistedStateMock, subscribeToControlStateUpdatesMock, syncControlStateMock } =
  vi.hoisted(() => ({
    openMock: vi.fn(),
    isTauriMock: vi.fn(),
    loadPersistedStateMock: vi.fn(),
    subscribeToControlStateUpdatesMock: vi.fn(),
    syncControlStateMock: vi.fn(),
  }));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => openMock(...args),
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => isTauriMock(),
}));

vi.mock('../lib/tauri', () => ({
  loadPersistedState: (...args: unknown[]) => loadPersistedStateMock(...args),
  subscribeToControlStateUpdates: (...args: unknown[]) => subscribeToControlStateUpdatesMock(...args),
  syncControlState: (...args: unknown[]) => syncControlStateMock(...args),
}));

afterEach(() => {
  cleanup();
});

describe('App workspace creation', () => {
  beforeEach(() => {
    openMock.mockReset();
    isTauriMock.mockReset();
    loadPersistedStateMock.mockReset();
    subscribeToControlStateUpdatesMock.mockReset();
    syncControlStateMock.mockReset();
    loadPersistedStateMock.mockResolvedValue(null);
    subscribeToControlStateUpdatesMock.mockResolvedValue(() => undefined);
    syncControlStateMock.mockResolvedValue(null);
    useAppStore.setState((state) => ({
      ...state,
      workspaces: [],
      activeWorkspaceId: null,
      nextWorkspaceNumber: 1,
    }));
  });

  it('creates a browser preview workspace without calling the Tauri dialog outside Tauri', async () => {
    isTauriMock.mockReturnValue(false);

    render(<App />);

    await screen.findByRole('button', { name: 'Create Workspace' });
    await userEvent.click(screen.getByRole('button', { name: 'Create Workspace' }));

    await waitFor(() => {
      expect(useAppStore.getState().workspaces).toHaveLength(1);
    });

    expect(openMock).not.toHaveBeenCalled();
    expect(useAppStore.getState().workspaces[0].rootPath).toBe('browser://preview-workspace');
    expect(screen.getByRole('tab', { name: /workspace 1/i })).toBeInTheDocument();
  });

  it('uses the Tauri dialog selection when running inside Tauri', async () => {
    isTauriMock.mockReturnValue(true);
    openMock.mockResolvedValue('C:/repo');

    render(<App />);

    await screen.findByRole('button', { name: 'Create Workspace' });
    await userEvent.click(screen.getByRole('button', { name: 'Create Workspace' }));

    await waitFor(() => {
      expect(useAppStore.getState().workspaces).toHaveLength(1);
    });

    expect(openMock).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
      title: 'Select workspace folder',
    });
    expect(useAppStore.getState().workspaces[0].rootPath).toBe('C:/repo');
  });

  it('holds the empty-state controls until control-state bootstrap completes', async () => {
    isTauriMock.mockReturnValue(false);
    loadPersistedStateMock.mockImplementation(() => new Promise(() => undefined));

    render(<App />);

    expect(screen.getByText('Restoring workspace state...')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create Workspace' })).not.toBeInTheDocument();
  });

  it('keeps keyboard shortcuts inert until control-state bootstrap completes', async () => {
    isTauriMock.mockReturnValue(false);
    loadPersistedStateMock.mockImplementation(() => new Promise(() => undefined));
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
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
    }));

    render(<App />);

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '|',
        ctrlKey: true,
        shiftKey: true,
      }),
    );

    expect(useAppStore.getState().workspaces[0].layoutTree).toEqual({
      kind: 'pane',
      paneId: 'pane-1',
    });
    expect(Object.keys(useAppStore.getState().workspaces[0].panes)).toEqual(['pane-1']);
  });
});
