import { create } from 'zustand';
import { LayoutTree, PaneStatus, Pane, SplitNode } from '../types';

interface PaneState {
  layout: LayoutTree;
  activePaneId: string | null;
  setPaneStatus: (id: string, status: PaneStatus) => void;
  splitPane: (id: string, direction: 'horizontal' | 'vertical', newPaneType: 'terminal' | 'browser') => void;
  closePane: (id: string) => void;
  setActivePaneId: (id: string | null) => void;
}

const isSplitNode = (node: LayoutTree): node is SplitNode => {
  return 'direction' in node;
};

// Recursive helper to update a node in the tree
const updateNode = (node: LayoutTree, id: string, updater: (node: Pane) => Partial<Pane>): LayoutTree => {
  if (!isSplitNode(node)) {
    if (node.id === id) {
      return { ...node, ...updater(node) };
    }
    return node;
  }

  return {
    ...node,
    children: node.children.map((child) => updateNode(child, id, updater)),
  };
};

// Recursive helper to split a pane
const splitNode = (
  node: LayoutTree,
  id: string,
  direction: 'horizontal' | 'vertical',
  newPaneType: 'terminal' | 'browser'
): LayoutTree => {
  if (node.id === id) {
    const newId = `pane-${Math.random().toString(36).substr(2, 9)}`;
    return {
      id: `split-${Math.random().toString(36).substr(2, 9)}`,
      direction,
      children: [
        node,
        { id: newId, type: newPaneType, status: 'idle' }
      ],
    };
  }

  if (isSplitNode(node)) {
    return {
      ...node,
      children: node.children.map((child) => splitNode(child, id, direction, newPaneType)),
    };
  }

  return node;
};

// Recursive helper to remove a pane
const removeNode = (node: LayoutTree, id: string): LayoutTree | null => {
  if (node.id === id) {
    return null;
  }

  if (isSplitNode(node)) {
    const newChildren = node.children
      .map(child => removeNode(child, id))
      .filter((child): child is LayoutTree => child !== null);

    if (newChildren.length === 0) {
      return null;
    }

    if (newChildren.length === 1) {
      return newChildren[0];
    }

    return {
      ...node,
      children: newChildren,
    };
  }

  return node;
};

const getFirstPaneId = (node: LayoutTree): string | null => {
  if (!isSplitNode(node)) {
    return node.id;
  }
  if (node.children.length > 0) {
    return getFirstPaneId(node.children[0]);
  }
  return null;
};

export const usePaneStore = create<PaneState>((set) => ({
  layout: {
    id: 'root-pane-1',
    type: 'terminal',
    status: 'idle',
  },
  activePaneId: 'root-pane-1',
  setActivePaneId: (id) => set({ activePaneId: id }),
  setPaneStatus: (id, status) =>
    set((state) => ({
      layout: updateNode(state.layout, id, () => ({ status })),
    })),
  splitPane: (id, direction, newPaneType) =>
    set((state) => {
      const newLayout = splitNode(state.layout, id, direction, newPaneType);
      return { layout: newLayout };
    }),
  closePane: (id) =>
    set((state) => {
      let newLayout = removeNode(state.layout, id);
      
      // If the last pane was removed, recreate a default root pane
      if (newLayout === null) {
        newLayout = {
          id: `pane-${Math.random().toString(36).substr(2, 9)}`,
          type: 'terminal',
          status: 'idle',
        };
      }

      let newActiveId = state.activePaneId;
      if (state.activePaneId === id || state.activePaneId === null) {
        newActiveId = getFirstPaneId(newLayout);
      }

      return { layout: newLayout, activePaneId: newActiveId };
    }),
}));
