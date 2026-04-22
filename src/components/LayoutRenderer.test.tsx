import { cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../store/appStore';
import { LayoutRenderer } from './LayoutRenderer';

class TestPointerEvent extends MouseEvent {
  pointerId: number;

  constructor(type: string, init: MouseEventInit & { pointerId?: number } = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
  }
}

const dispatchPointerEvent = (
  target: Element,
  type: string,
  init: MouseEventInit & { pointerId?: number } = {},
) => {
  target.dispatchEvent(new TestPointerEvent(type, { bubbles: true, cancelable: true, ...init }));
};

describe('LayoutRenderer', () => {
  const originalPointerEvent = globalThis.PointerEvent;

  beforeAll(() => {
    Object.defineProperty(globalThis, 'PointerEvent', {
      configurable: true,
      value: TestPointerEvent,
    });
  });

  afterAll(() => {
    Object.defineProperty(globalThis, 'PointerEvent', {
      configurable: true,
      value: originalPointerEvent,
    });
  });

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

  it('updates the split ratio from separator pointer drag and clamps it', () => {
    render(
      <LayoutRenderer
        workspaceId="workspace-1"
        node={useAppStore.getState().workspaces[0].layoutTree}
      />,
    );

    const separator = screen.getByRole('separator', { name: 'Resize columns' });
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();

    Object.defineProperties(separator, {
      setPointerCapture: {
        configurable: true,
        value: setPointerCapture,
      },
      releasePointerCapture: {
        configurable: true,
        value: releasePointerCapture,
      },
    });

    Object.defineProperty(separator.parentElement, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        width: 100,
        height: 80,
        top: 0,
        left: 0,
        bottom: 80,
        right: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    dispatchPointerEvent(separator, 'pointerdown', { pointerId: 7, clientX: 50 });
    dispatchPointerEvent(separator, 'pointermove', { pointerId: 7, clientX: 120 });
    dispatchPointerEvent(separator, 'pointerup', { pointerId: 7, clientX: 120 });

    expect(setPointerCapture).toHaveBeenCalledTimes(1);
    expect(releasePointerCapture).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().workspaces[0].layoutTree).toMatchObject({
      kind: 'split',
      id: 'split-1',
      ratio: 0.8,
    });
  });

  it('cleans up drag state on unmount and renders nested splits recursively', () => {
    const nestedNode = {
      kind: 'split' as const,
      id: 'split-root',
      direction: 'vertical' as const,
      ratio: 0.45,
      first: { kind: 'pane' as const, paneId: 'pane-1' },
      second: {
        kind: 'split' as const,
        id: 'split-nested',
        direction: 'horizontal' as const,
        ratio: 0.35,
        first: { kind: 'pane' as const, paneId: 'pane-2' },
        second: { kind: 'pane' as const, paneId: 'pane-3' },
      },
    };

    useAppStore.setState((state) => ({
      ...state,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id !== 'workspace-1'
          ? workspace
          : {
              ...workspace,
              layoutTree: nestedNode,
              panes: {
                ...workspace.panes,
                'pane-3': {
                  id: 'pane-3',
                  workspaceId: 'workspace-1',
                  shellType: 'powershell',
                  title: 'PowerShell',
                  status: 'running',
                  createdAt: '2026-04-22T00:00:00.000Z',
                },
              },
            },
      ),
    }));

    const { unmount } = render(<LayoutRenderer workspaceId="workspace-1" node={nestedNode} />);

    const separators = screen.getAllByRole('separator');
    const rootSeparator = screen.getByRole('separator', { name: 'Resize rows' });

    Object.defineProperties(rootSeparator, {
      setPointerCapture: {
        configurable: true,
        value: vi.fn(),
      },
      releasePointerCapture: {
        configurable: true,
        value: vi.fn(),
      },
    });

    Object.defineProperty(rootSeparator.parentElement, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        width: 100,
        height: 100,
        top: 0,
        left: 0,
        bottom: 100,
        right: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    dispatchPointerEvent(rootSeparator, 'pointerdown', { pointerId: 9, clientY: 50 });

    expect(separators).toHaveLength(2);
    expect(screen.getByRole('combobox', { name: 'Shell for pane-3' })).toBeInTheDocument();
    expect(document.body.style.cursor).toBe('row-resize');
    expect(document.body.style.userSelect).toBe('none');

    unmount();

    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');
  });
});
