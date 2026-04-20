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
  if (!isSplitNode(node)) {
    if (node.id === id) {
      const newId = `pane-${Math.random().toString(36).substr(2, 9)}`;
      return {
        id: `split-${Math.random().toString(36).substr(2, 9)}`,
        direction,
        children: [
          { ...node },
          { id: newId, type: newPaneType, status: 'idle' }
        ],
      };
    }
    return node;
  }

  return {
    ...node,
    children: node.children.map((child) => splitNode(child, id, direction, newPaneType)),
  };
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
    set((state) => ({
      layout: splitNode(state.layout, id, direction, newPaneType),
    })),
  closePane: (_id) =>
    set((state) => {
      // Very simple close logic for MVP: just don't let root be closed alone if it's the last one
      // In a real app, this would prune the tree properly
      return state;
    }),
}));
