import { describe, expect, it } from 'vitest';
import {
  createInitialWorkspaceLayout,
  splitPaneNode,
  closePaneNode,
  updateSplitRatio,
  collectPaneIds,
} from './layoutTree';
import type { BinarySplitNode } from '../types';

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

  it('preserves identity when splitting an unknown pane id', () => {
    const layout = splitPaneNode(
      splitPaneNode(createInitialWorkspaceLayout('pane-1'), 'pane-1', 'horizontal', 'pane-2'),
      'pane-2',
      'vertical',
      'pane-3',
    );

    const next = splitPaneNode(layout, 'pane-does-not-exist', 'horizontal', 'pane-4');
    expect(next).toBe(layout);
  });

  it('preserves identity when closing an unknown pane id', () => {
    const layout = splitPaneNode(
      splitPaneNode(createInitialWorkspaceLayout('pane-1'), 'pane-1', 'horizontal', 'pane-2'),
      'pane-2',
      'vertical',
      'pane-3',
    );

    const next = closePaneNode(layout, 'pane-does-not-exist');
    expect(next).toBe(layout);
  });

  it('preserves identity when updating an unknown split id', () => {
    const layout = splitPaneNode(
      splitPaneNode(createInitialWorkspaceLayout('pane-1'), 'pane-1', 'horizontal', 'pane-2'),
      'pane-2',
      'vertical',
      'pane-3',
    );

    const next = updateSplitRatio(layout, 'split-does-not-exist', 0.6);
    expect(next).toBe(layout);
  });

  it('preserves identity when updating a target split to its existing effective ratio', () => {
    const layout = splitPaneNode(
      createInitialWorkspaceLayout('pane-1'),
      'pane-1',
      'horizontal',
      'pane-2',
    );

    const splitId = (layout as Extract<typeof layout, { kind: 'split' }>).id;
    const next = updateSplitRatio(layout, splitId, 0.5);

    expect(next).toBe(layout);
  });

  it('clamps split ratios to the lower bound', () => {
    const layout = splitPaneNode(
      splitPaneNode(createInitialWorkspaceLayout('pane-1'), 'pane-1', 'horizontal', 'pane-2'),
      'pane-2',
      'vertical',
      'pane-3',
    );

    const rootSplit = (layout as Extract<typeof layout, { kind: 'split' }>).id;
    const next = updateSplitRatio(layout, rootSplit, 0.1);

    expect(next.kind).toBe('split');
    expect((next as Extract<typeof next, { kind: 'split' }>).ratio).toBe(0.2);
  });

  it('updates a nested split node by id', () => {
    const layout = splitPaneNode(
      splitPaneNode(createInitialWorkspaceLayout('pane-1'), 'pane-1', 'horizontal', 'pane-2'),
      'pane-2',
      'vertical',
      'pane-3',
    );

    const splitLayout = layout as BinarySplitNode;
    const nestedSplitId = splitLayout.second.kind === 'split' ? splitLayout.second.id : '';

    const next = updateSplitRatio(layout, nestedSplitId, 0.1);

    expect(next).not.toBe(layout);
    expect((next as Extract<typeof next, { kind: 'split' }>).second.kind).toBe('split');
    expect(
      ((next as Extract<typeof next, { kind: 'split' }>).second as Extract<
        typeof next,
        { kind: 'split' }
      >).ratio,
    ).toBe(0.2);
  });
});
