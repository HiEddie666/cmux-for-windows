import { describe, expect, it } from 'vitest';
import {
  createInitialWorkspaceLayout,
  splitPaneNode,
  closePaneNode,
  updateSplitRatio,
  collectPaneIds,
} from './layoutTree';

describe('layoutTree', () => {
  it('splits a pane into a binary split node with two pane children', () => {
    const layout = createInitialWorkspaceLayout('pane-1');
    const next = splitPaneNode(layout, 'pane-1', 'horizontal', 'pane-2');

    expect(next.kind).toBe('split');
    expect(collectPaneIds(next)).toEqual(['pane-1', 'pane-2']);
  });

  it('closes one pane and collapses back to a single pane node', () => {
    const layout = splitPaneNode(
      createInitialWorkspaceLayout('pane-1'),
      'pane-1',
      'vertical',
      'pane-2',
    );

    const next = closePaneNode(layout, 'pane-2');
    expect(next.kind).toBe('pane');
    expect(collectPaneIds(next)).toEqual(['pane-1']);
  });

  it('updates split ratio within min/max guard rails', () => {
    const layout = splitPaneNode(
      createInitialWorkspaceLayout('pane-1'),
      'pane-1',
      'horizontal',
      'pane-2',
    );

    const next = updateSplitRatio(layout, (layout as any).id, 0.95);
    const split = next as Extract<typeof next, { kind: 'split' }>;
    expect(next.kind).toBe('split');
    expect(split.ratio).toBe(0.8);
  });
});
