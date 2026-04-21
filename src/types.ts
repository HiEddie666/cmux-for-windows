export type PaneType = 'terminal' | 'browser';
export type PaneStatus = 'idle' | 'running' | 'needs_input';

export type BinarySplitDirection = 'horizontal' | 'vertical';

export interface BinaryPaneNode {
  kind: 'pane';
  paneId: string;
}

export interface BinarySplitNode {
  kind: 'split';
  id: string;
  direction: BinarySplitDirection;
  ratio: number;
  first: BinaryLayoutNode;
  second: BinaryLayoutNode;
}

export type BinaryLayoutNode = BinaryPaneNode | BinarySplitNode;

export interface Pane {
  id: string;
  type: PaneType;
  status: PaneStatus;
  url?: string; // For browser
}

export interface SplitNode {
  id: string;
  direction: 'horizontal' | 'vertical';
  children: (Pane | SplitNode)[];
}

export type LayoutTree = Pane | SplitNode;
