import { BinaryLayoutNode, BinaryPaneNode, BinarySplitDirection, BinarySplitNode } from '../types';

const clampRatio = (ratio: number) => Math.max(0.2, Math.min(0.8, ratio));

export const createInitialWorkspaceLayout = (paneId: string): BinaryPaneNode => ({
  kind: 'pane',
  paneId,
});

export const collectPaneIds = (node: BinaryLayoutNode): string[] =>
  node.kind === 'pane'
    ? [node.paneId]
    : [...collectPaneIds(node.first), ...collectPaneIds(node.second)];

export const splitPaneNode = (
  node: BinaryLayoutNode,
  targetPaneId: string,
  direction: BinarySplitDirection,
  newPaneId: string,
): BinaryLayoutNode => {
  if (node.kind === 'pane') {
    if (node.paneId !== targetPaneId) return node;

    return {
      kind: 'split',
      id: `split-${targetPaneId}-${newPaneId}`,
      direction,
      ratio: 0.5,
      first: node,
      second: { kind: 'pane', paneId: newPaneId },
    };
  }

  const first = splitPaneNode(node.first, targetPaneId, direction, newPaneId);
  const second = splitPaneNode(node.second, targetPaneId, direction, newPaneId);

  if (first === node.first && second === node.second) return node;

  return {
    ...node,
    first,
    second,
  } satisfies BinarySplitNode;
};

export const closePaneNode = (node: BinaryLayoutNode, targetPaneId: string): BinaryLayoutNode => {
  if (node.kind === 'pane') return node;

  if (node.first.kind === 'pane' && node.first.paneId === targetPaneId) return node.second;
  if (node.second.kind === 'pane' && node.second.paneId === targetPaneId) return node.first;

  const first = closePaneNode(node.first, targetPaneId);
  const second = closePaneNode(node.second, targetPaneId);

  if (first === node.first && second === node.second) return node;

  return {
    ...node,
    first,
    second,
  } satisfies BinarySplitNode;
};

export const updateSplitRatio = (
  node: BinaryLayoutNode,
  splitId: string,
  ratio: number,
): BinaryLayoutNode => {
  if (node.kind === 'pane') return node;
  if (node.id === splitId) {
    const nextRatio = clampRatio(ratio);
    if (nextRatio === node.ratio) return node;

    return { ...node, ratio: nextRatio };
  }

  const first = updateSplitRatio(node.first, splitId, ratio);
  const second = updateSplitRatio(node.second, splitId, ratio);

  if (first === node.first && second === node.second) return node;

  return {
    ...node,
    first,
    second,
  } satisfies BinarySplitNode;
};
