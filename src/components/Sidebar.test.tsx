import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Sidebar } from './Sidebar';
import type { WorkspaceState } from '../types';

const createWorkspace = (sidebarSnapshot: WorkspaceState['sidebarSnapshot']): WorkspaceState => ({
  id: 'workspace-1',
  name: 'Workspace 1',
  rootPath: 'C:/repo',
  activePaneId: 'pane-1',
  layoutTree: { kind: 'pane', paneId: 'pane-1' },
  panes: {},
  sidebarSnapshot,
  createdAt: '2026-04-22T00:00:00.000Z',
  updatedAt: '2026-04-22T00:00:00.000Z',
});

afterEach(() => {
  cleanup();
});

describe('Sidebar git summary', () => {
  it('shows unknown git state before any snapshot has been observed', () => {
    render(
      <Sidebar
        workspace={createWorkspace({
          rootPath: 'C:/repo',
          gitDirty: false,
          activePorts: [],
          sessionSummaries: [],
        })}
      />,
    );

    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(screen.queryByText('Clean')).not.toBeInTheDocument();
  });

  it('shows not-a-repo once the snapshot has been observed without a branch', () => {
    render(
      <Sidebar
        workspace={createWorkspace({
          rootPath: 'C:/repo',
          gitDirty: false,
          activePorts: [],
          sessionSummaries: [],
          lastObservedAt: '2026-04-22T00:00:00.000Z',
        })}
      />,
    );

    expect(screen.getByText('Not a repo')).toBeInTheDocument();
    expect(screen.queryByText('Unknown')).not.toBeInTheDocument();
    expect(screen.queryByText('Clean')).not.toBeInTheDocument();
  });

  it('shows a degraded git state instead of not-a-repo when observer errors are present', () => {
    render(
      <Sidebar
        workspace={createWorkspace({
          rootPath: 'C:/repo',
          gitDirty: false,
          activePorts: [],
          sessionSummaries: [],
          observationErrors: ['git HEAD is detached'],
          lastObservedAt: '2026-04-22T00:00:00.000Z',
        })}
      />,
    );

    expect(screen.getAllByText('Observer degraded')).toHaveLength(2);
    expect(screen.getByText('git HEAD is detached')).toBeInTheDocument();
    expect(screen.queryByText('Not a repo')).not.toBeInTheDocument();
  });
});
