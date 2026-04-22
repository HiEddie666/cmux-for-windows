import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../store/appStore';
import { LayoutRenderer } from './LayoutRenderer';

describe('LayoutRenderer', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    useAppStore.setState((state) => ({
      ...state,
      workspaces: [
        {
          id: 'workspace-1',
          name: 'Workspace 1',
          rootPath: 'C:/work/repo',
          layoutTree: {
            kind: 'split',
            id: 'split-1',
            direction: 'horizontal',
            ratio: 0.5,
            first: { kind: 'pane', paneId: 'pane-1' },
            second: { kind: 'pane', paneId: 'pane-2' },
          },
          panes: {
            'pane-1': {
              id: 'pane-1',
              workspaceId: 'workspace-1',
              shellType: 'powershell',
              title: 'PowerShell',
              status: 'idle',
              createdAt: '2026-04-22T00:00:00.000Z',
            },
            'pane-2': {
              id: 'pane-2',
              workspaceId: 'workspace-1',
              shellType: 'cmd',
              title: 'CMD',
              status: 'needs_input',
              statusReason: 'Approve pending command',
              createdAt: '2026-04-22T00:00:00.000Z',
            },
          },
          activePaneId: 'pane-1',
          sidebarSnapshot: {
            rootPath: 'C:/work/repo',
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

  it('renders a resize handle for split nodes', () => {
    render(
      <LayoutRenderer
        workspaceId="workspace-1"
        node={{
          kind: 'split',
          id: 'split-1',
          direction: 'horizontal',
          ratio: 0.5,
          first: { kind: 'pane', paneId: 'pane-1' },
          second: { kind: 'pane', paneId: 'pane-2' },
        }}
      />,
    );

    expect(screen.getByRole('separator')).toBeInTheDocument();
  });

  it('renders shell controls and status reason for pane nodes from workspace state', () => {
    render(<LayoutRenderer workspaceId="workspace-1" node={{ kind: 'pane', paneId: 'pane-2' }} />);

    expect(screen.getByRole('combobox', { name: 'Shell for pane-2' })).toHaveValue('cmd');
    expect(screen.getByText('Approve pending command')).toBeInTheDocument();
    expect(screen.getByText('needs input')).toBeInTheDocument();
  });
});
