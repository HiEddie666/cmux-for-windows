import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useAppStore } from '../store/appStore';

const openMock = vi.fn();
const isTauriMock = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => openMock(...args),
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => isTauriMock(),
}));

afterEach(() => {
  cleanup();
});

describe('App workspace creation', () => {
  beforeEach(() => {
    openMock.mockReset();
    isTauriMock.mockReset();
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
});
