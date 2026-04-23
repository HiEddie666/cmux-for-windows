export type PaneType = 'terminal' | 'browser';
export type PaneStatus = 'idle' | 'running' | 'needs_input';
export type ShellType = 'powershell' | 'cmd';
export type ControlApiStatus = 'available' | 'degraded';

export interface ControlApiState {
  status: ControlApiStatus;
  address?: string;
  message?: string;
}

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
export type LayoutNode = BinaryLayoutNode;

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

export interface PaneRecord {
  id: string;
  workspaceId: string;
  shellType: ShellType;
  title: string;
  status: PaneStatus;
  statusReason?: string;
  sessionId?: string;
  cwd?: string;
  createdAt: string;
}

export interface SidebarSnapshot {
  rootPath: string;
  gitBranch?: string;
  gitDirty: boolean;
  activePorts: number[];
  sessionSummaries: Array<{
    paneId: string;
    shellType: ShellType;
    status: PaneStatus;
    reason?: string;
  }>;
  observationErrors?: string[];
  lastObservedAt?: string;
}

export interface WorkspaceState {
  id: string;
  name: string;
  rootPath: string;
  layoutTree: LayoutNode;
  panes: Record<string, PaneRecord>;
  activePaneId: string;
  sidebarSnapshot: SidebarSnapshot;
  createdAt: string;
  updatedAt: string;
}
