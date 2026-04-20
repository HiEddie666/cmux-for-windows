export type PaneType = 'terminal' | 'browser';
export type PaneStatus = 'idle' | 'running' | 'needs_input';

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
