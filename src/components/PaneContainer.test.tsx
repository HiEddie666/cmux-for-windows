import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PaneContainer } from './PaneContainer';
import { useAppStore } from '../store/appStore';

describe('PaneContainer', () => {
  beforeEach(() => {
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
              status: 'running',
              sessionId: 'session-1',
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
      activeWorkspaceId: 'workspace-1',
      nextWorkspaceNumber: 2,
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('disables shell switching while the pane session is active', () => {
    render(
      <PaneContainer workspaceId="workspace-1" paneId="pane-1">
        <div>pane</div>
      </PaneContainer>,
    );

    const shellSelect = screen.getByLabelText('Shell for pane-1') as HTMLSelectElement;
    expect(shellSelect.disabled).toBe(true);

    fireEvent.change(shellSelect, { target: { value: 'cmd' } });

    const pane = useAppStore.getState().workspaces[0].panes['pane-1'];
    expect(pane.shellType).toBe('powershell');
  });
});
