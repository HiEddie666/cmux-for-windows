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

  return {
    ...node,
    first: splitPaneNode(node.first, targetPaneId, direction, newPaneId),
    second: splitPaneNode(node.second, targetPaneId, direction, newPaneId),
  } satisfies BinarySplitNode;
};

export const closePaneNode = (node: BinaryLayoutNode, targetPaneId: string): BinaryLayoutNode => {
  if (node.kind === 'pane') return node;

  if (node.first.kind === 'pane' && node.first.paneId === targetPaneId) return node.second;
  if (node.second.kind === 'pane' && node.second.paneId === targetPaneId) return node.first;

  return {
    ...node,
    first: closePaneNode(node.first, targetPaneId),
    second: closePaneNode(node.second, targetPaneId),
  } satisfies BinarySplitNode;
};

export const updateSplitRatio = (
  node: BinaryLayoutNode,
  splitId: string,
  ratio: number,
): BinaryLayoutNode => {
  if (node.kind === 'pane') return node;
  if (node.id === splitId) return { ...node, ratio: clampRatio(ratio) };

  return {
    ...node,
    first: updateSplitRatio(node.first, splitId, ratio),
    second: updateSplitRatio(node.second, splitId, ratio),
  } satisfies BinarySplitNode;
};
