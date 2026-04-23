# Cmux for Windows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the current Tauri scaffold into a Windows-first, multi-workspace AI terminal with recursive split panes, draggable resize, local attention API, and persisted workspace structure.

**Architecture:** Keep React responsible for rendering and user interaction, while Rust owns PTY lifecycle, observers, persistence IO, and the localhost control API. Replace the current single-tree pane store with a workspace-first state model that persists layout structure and mirrors backend events.

**Tech Stack:** Tauri v2, Rust, React 19, TypeScript, Zustand, xterm.js, Vitest, portable-pty, axum, tokio, git2, netstat2.

---

## Planned File Structure

- `package.json` - add test scripts and desktop dialog dependency
- `vitest.config.ts` - configure jsdom-based frontend tests
- `src/test/setup.ts` - shared test setup
- `src/types.ts` - shared frontend app/workspace/pane/layout types
- `src/lib/layoutTree.ts` - pure binary split tree helpers
- `src/lib/layoutTree.test.ts` - tests for split/close/resize/focus helpers
- `src/store/appStore.ts` - workspace-first Zustand store
- `src/store/appStore.test.ts` - store hydration and status aggregation tests
- `src/components/WorkspaceTabs.tsx` - top tab strip with attention indicators
- `src/components/Sidebar.tsx` - workspace/git/ports/sessions summary
- `src/components/LayoutRenderer.tsx` - recursive binary layout renderer
- `src/components/ResizeHandle.tsx` - draggable split ratio handle
- `src/components/PaneContainer.tsx` - active and needs_input frame
- `src/components/TerminalPane.tsx` - xterm.js host per pane
- `src/hooks/useKeyboardShortcuts.ts` - global keyboard-first controls
- `src/lib/tauri.ts` - typed frontend bridge for commands/events
- `src/App.tsx` - compose tabs, sidebar, layout canvas
- `src-tauri/Cargo.toml` - add backend crates
- `src-tauri/src/models.rs` - backend app/workspace/session models
- `src-tauri/src/persistence.rs` - JSON read/write for persisted app state
- `src-tauri/src/session.rs` - PTY session manager
- `src-tauri/src/observers.rs` - git/port/session snapshot workers
- `src-tauri/src/control_api.rs` - localhost HTTP API
- `src-tauri/src/commands.rs` - Tauri command surface
- `src-tauri/src/lib.rs` - wire services into Tauri app lifecycle

### Task 1: Add Frontend Test Harness and Pure Layout Tree Helpers

**Files:**
- Modify: `package.json`
- Create: `vitest.config.ts`
- Create: `src/test/setup.ts`
- Modify: `src/types.ts`
- Create: `src/lib/layoutTree.ts`
- Create: `src/lib/layoutTree.test.ts`

- [ ] **Step 1: Write failing layout-tree tests**

```ts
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
    expect(next.kind).toBe('split');
    expect(next.ratio).toBe(0.8);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- src/lib/layoutTree.test.ts`  
Expected: FAIL because `test` script and `src/lib/layoutTree.ts` do not exist yet.

- [ ] **Step 3: Add Vitest tooling**

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "tauri": "tauri"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.6.3",
    "@testing-library/react": "^16.1.0",
    "@testing-library/user-event": "^14.5.2",
    "jsdom": "^25.0.1",
    "vitest": "^2.1.8"
  }
}
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
```

```ts
// src/test/setup.ts
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 4: Implement binary layout types and helpers**

```ts
// src/types.ts
export type ShellType = 'powershell' | 'cmd';
export type PaneStatus = 'idle' | 'running' | 'needs_input';
export type SplitDirection = 'horizontal' | 'vertical';

export interface PaneNode {
  kind: 'pane';
  paneId: string;
}

export interface SplitNode {
  kind: 'split';
  id: string;
  direction: SplitDirection;
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = PaneNode | SplitNode;
```

```ts
// src/lib/layoutTree.ts
import { LayoutNode, PaneNode, SplitDirection, SplitNode } from '../types';

const clampRatio = (ratio: number) => Math.max(0.2, Math.min(0.8, ratio));

export const createInitialWorkspaceLayout = (paneId: string): PaneNode => ({
  kind: 'pane',
  paneId,
});

export const collectPaneIds = (node: LayoutNode): string[] =>
  node.kind === 'pane'
    ? [node.paneId]
    : [...collectPaneIds(node.first), ...collectPaneIds(node.second)];

export const splitPaneNode = (
  node: LayoutNode,
  targetPaneId: string,
  direction: SplitDirection,
  newPaneId: string,
): LayoutNode => {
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
  };
};

export const closePaneNode = (node: LayoutNode, targetPaneId: string): LayoutNode => {
  if (node.kind === 'pane') return node;

  if (node.first.kind === 'pane' && node.first.paneId === targetPaneId) return node.second;
  if (node.second.kind === 'pane' && node.second.paneId === targetPaneId) return node.first;

  return {
    ...node,
    first: closePaneNode(node.first, targetPaneId),
    second: closePaneNode(node.second, targetPaneId),
  };
};

export const updateSplitRatio = (
  node: LayoutNode,
  splitId: string,
  ratio: number,
): LayoutNode => {
  if (node.kind === 'pane') return node;
  if (node.id === splitId) return { ...node, ratio: clampRatio(ratio) };

  return {
    ...node,
    first: updateSplitRatio(node.first, splitId, ratio),
    second: updateSplitRatio(node.second, splitId, ratio),
  };
};
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run test -- src/lib/layoutTree.test.ts`  
Expected: PASS with 3 passing tests.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json vitest.config.ts src/test/setup.ts src/types.ts src/lib/layoutTree.ts src/lib/layoutTree.test.ts
git commit -m "test: add layout tree coverage"
```

### Task 2: Replace Single-Pane Store with Workspace-First Zustand State

**Files:**
- Create: `src/store/appStore.ts`
- Create: `src/store/appStore.test.ts`
- Modify: `src/types.ts`
- Delete: `src/store/paneStore.ts`

- [ ] **Step 1: Write failing store tests**

```ts
import { describe, expect, it } from 'vitest';
import { createAppStore } from './appStore';

describe('appStore', () => {
  it('creates a workspace with default name and root path', () => {
    const store = createAppStore();
    store.getState().createWorkspace('C:/work/repo');

    expect(store.getState().workspaces).toHaveLength(1);
    expect(store.getState().workspaces[0].name).toBe('Workspace 1');
  });

  it('flags a workspace tab when any pane needs input', () => {
    const store = createAppStore();
    const workspace = store.getState().createWorkspace('C:/work/repo');
    const paneId = workspace.activePaneId;

    store.getState().setPaneStatus(workspace.id, paneId, 'needs_input', 'approve command');

    expect(store.getState().workspaceHasAttention(workspace.id)).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- src/store/appStore.test.ts`  
Expected: FAIL because `src/store/appStore.ts` does not exist.

- [ ] **Step 3: Define workspace-centric frontend types**

```ts
// append to src/types.ts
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
```

- [ ] **Step 4: Implement the store**

```ts
// src/store/appStore.ts
import { createStore } from 'zustand/vanilla';
import { create } from 'zustand';
import { createInitialWorkspaceLayout, collectPaneIds, splitPaneNode, closePaneNode } from '../lib/layoutTree';
import { PaneStatus, WorkspaceState } from '../types';

export interface AppStoreState {
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
  createWorkspace: (rootPath: string) => WorkspaceState;
  setActiveWorkspace: (workspaceId: string) => void;
  setActivePane: (workspaceId: string, paneId: string) => void;
  setPaneShellType: (workspaceId: string, paneId: string, shellType: 'powershell' | 'cmd') => void;
  setPaneStatus: (workspaceId: string, paneId: string, status: PaneStatus, reason?: string) => void;
  splitPane: (workspaceId: string, paneId: string, direction: 'horizontal' | 'vertical') => void;
  closePane: (workspaceId: string, paneId: string) => void;
  updateSplitRatio: (workspaceId: string, splitId: string, ratio: number) => void;
  updateSidebarSnapshot: (workspaceId: string, snapshot: WorkspaceState['sidebarSnapshot']) => void;
  focusNextPane: (workspaceId: string) => void;
  focusNextWorkspace: () => void;
  focusPreviousWorkspace: () => void;
  workspaceHasAttention: (workspaceId: string) => boolean;
}

const now = () => new Date().toISOString();

export const createAppStore = () =>
  createStore<AppStoreState>((set, get) => ({
    workspaces: [],
    activeWorkspaceId: null,
    nextWorkspaceNumber: 1,
    createWorkspace: (rootPath) => {
      const paneId = `pane-${crypto.randomUUID()}`;
      const workspace: WorkspaceState = {
        id: `workspace-${crypto.randomUUID()}`,
        name: `Workspace ${get().nextWorkspaceNumber}`,
        rootPath,
        layoutTree: createInitialWorkspaceLayout(paneId),
        panes: {
          [paneId]: {
            id: paneId,
            workspaceId: '',
            shellType: 'powershell',
            title: 'PowerShell',
            status: 'idle',
            createdAt: now(),
          },
        },
        activePaneId: paneId,
        sidebarSnapshot: {
          rootPath,
          gitDirty: false,
          activePorts: [],
          sessionSummaries: [],
        },
        createdAt: now(),
        updatedAt: now(),
      };
      workspace.panes[paneId].workspaceId = workspace.id;

      set((state) => ({
        workspaces: [...state.workspaces, workspace],
        activeWorkspaceId: workspace.id,
        nextWorkspaceNumber: state.nextWorkspaceNumber + 1,
      }));
      return workspace;
    },
    setActiveWorkspace: (workspaceId) => set({ activeWorkspaceId: workspaceId }),
    setActivePane: (workspaceId, paneId) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === workspaceId ? { ...workspace, activePaneId: paneId, updatedAt: now() } : workspace,
        ),
      })),
    setPaneShellType: (workspaceId, paneId, shellType) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id !== workspaceId
            ? workspace
            : {
                ...workspace,
                panes: {
                  ...workspace.panes,
                  [paneId]: {
                    ...workspace.panes[paneId],
                    shellType,
                    title: shellType === 'cmd' ? 'CMD' : 'PowerShell',
                  },
                },
                updatedAt: now(),
              },
        ),
      })),
    setPaneStatus: (workspaceId, paneId, status, reason) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id !== workspaceId
            ? workspace
            : {
                ...workspace,
                panes: {
                  ...workspace.panes,
                  [paneId]: {
                    ...workspace.panes[paneId],
                    status,
                    statusReason: reason,
                  },
                },
                updatedAt: now(),
              },
        ),
      })),
    splitPane: (workspaceId, paneId, direction) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) => {
          if (workspace.id !== workspaceId) return workspace;
          const newPaneId = `pane-${crypto.randomUUID()}`;
          return {
            ...workspace,
            layoutTree: splitPaneNode(workspace.layoutTree, paneId, direction, newPaneId),
            panes: {
              ...workspace.panes,
              [newPaneId]: {
                id: newPaneId,
                workspaceId,
                shellType: 'powershell',
                title: 'PowerShell',
                status: 'idle',
                createdAt: now(),
              },
            },
            activePaneId: newPaneId,
            updatedAt: now(),
          };
        }),
      })),
    closePane: (workspaceId, paneId) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) => {
          if (workspace.id !== workspaceId) return workspace;
          const nextLayout = closePaneNode(workspace.layoutTree, paneId);
          const remainingPaneIds = collectPaneIds(nextLayout);
          const nextPanes = Object.fromEntries(
            Object.entries(workspace.panes).filter(([id]) => remainingPaneIds.includes(id)),
          );
          return {
            ...workspace,
            layoutTree: nextLayout,
            panes: nextPanes,
            activePaneId: remainingPaneIds[0],
            updatedAt: now(),
          };
        }),
      })),
    updateSplitRatio: (workspaceId, splitId, ratio) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id !== workspaceId
            ? workspace
            : { ...workspace, layoutTree: updateSplitRatio(workspace.layoutTree, splitId, ratio), updatedAt: now() },
        ),
      })),
    updateSidebarSnapshot: (workspaceId, snapshot) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id !== workspaceId ? workspace : { ...workspace, sidebarSnapshot: snapshot, updatedAt: now() },
        ),
      })),
    focusNextPane: (workspaceId) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) => {
          if (workspace.id !== workspaceId) return workspace;
          const paneIds = collectPaneIds(workspace.layoutTree);
          const currentIndex = paneIds.indexOf(workspace.activePaneId);
          const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % paneIds.length;
          return { ...workspace, activePaneId: paneIds[nextIndex], updatedAt: now() };
        }),
      })),
    focusNextWorkspace: () =>
      set((state) => {
        if (!state.workspaces.length || !state.activeWorkspaceId) return state;
        const currentIndex = state.workspaces.findIndex((workspace) => workspace.id === state.activeWorkspaceId);
        const nextIndex = (currentIndex + 1) % state.workspaces.length;
        return { activeWorkspaceId: state.workspaces[nextIndex].id };
      }),
    focusPreviousWorkspace: () =>
      set((state) => {
        if (!state.workspaces.length || !state.activeWorkspaceId) return state;
        const currentIndex = state.workspaces.findIndex((workspace) => workspace.id === state.activeWorkspaceId);
        const nextIndex = (currentIndex - 1 + state.workspaces.length) % state.workspaces.length;
        return { activeWorkspaceId: state.workspaces[nextIndex].id };
      }),
    workspaceHasAttention: (workspaceId) => {
      const workspace = get().workspaces.find((item) => item.id === workspaceId);
      if (!workspace) return false;
      return Object.values(workspace.panes).some((pane) => pane.status === 'needs_input');
    },
  }));

export const useAppStore = create(createAppStore());
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run test -- src/store/appStore.test.ts`  
Expected: PASS with workspace creation and attention aggregation covered.

- [ ] **Step 6: Commit**

```bash
git add src/types.ts src/store/appStore.ts src/store/appStore.test.ts
git rm src/store/paneStore.ts
git commit -m "feat: add workspace-first app store"
```

### Task 3: Build App Shell with Workspace Tabs, Sidebar, and Keyboard Controls

**Files:**
- Modify: `package.json`
- Create: `src/components/WorkspaceTabs.tsx`
- Create: `src/components/Sidebar.tsx`
- Create: `src/hooks/useKeyboardShortcuts.ts`
- Modify: `src/App.tsx`
- Create: `src/components/WorkspaceTabs.test.tsx`

- [ ] **Step 1: Write failing tab-indicator test**

```tsx
import { render, screen } from '@testing-library/react';
import { WorkspaceTabs } from './WorkspaceTabs';

it('shows an attention dot when a workspace has a needs_input pane', () => {
  render(
    <WorkspaceTabs
      workspaces={[
        { id: 'w1', name: 'Workspace 1', hasAttention: true, active: true },
      ]}
      onSelect={() => {}}
      onCreate={() => {}}
    />,
  );

  expect(screen.getByLabelText('workspace-attention-w1')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- src/components/WorkspaceTabs.test.tsx`  
Expected: FAIL because `WorkspaceTabs.tsx` does not exist.

- [ ] **Step 3: Implement tabs, sidebar, and shortcuts**

```json
{
  "dependencies": {
    "@tauri-apps/plugin-dialog": "^2"
  }
}
```

```tsx
// src/components/WorkspaceTabs.tsx
export interface WorkspaceTabItem {
  id: string;
  name: string;
  hasAttention: boolean;
  active: boolean;
}

export function WorkspaceTabs({
  workspaces,
  onSelect,
  onCreate,
}: {
  workspaces: WorkspaceTabItem[];
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex h-10 items-center gap-2 border-b border-zinc-900 px-2">
      {workspaces.map((workspace) => (
        <button
          key={workspace.id}
          onClick={() => onSelect(workspace.id)}
          className={`rounded-md px-3 py-1 text-xs ${workspace.active ? 'bg-zinc-800 text-zinc-100' : 'bg-zinc-950 text-zinc-400'}`}
        >
          {workspace.name}
          {workspace.hasAttention && (
            <span
              aria-label={`workspace-attention-${workspace.id}`}
              className="ml-2 inline-block h-2 w-2 rounded-full bg-blue-400"
            />
          )}
        </button>
      ))}
      <button onClick={onCreate} className="ml-auto rounded-md border border-zinc-800 px-2 py-1 text-xs">
        New Workspace
      </button>
    </div>
  );
}
```

```tsx
// src/components/Sidebar.tsx
import { SidebarSnapshot, WorkspaceState } from '../types';

export function Sidebar({ workspace }: { workspace: WorkspaceState }) {
  const snapshot = workspace.sidebarSnapshot;
  return (
    <aside className="w-72 border-r border-zinc-900 bg-zinc-950/80 p-4 text-xs text-zinc-300">
      <section className="mb-5">
        <h2 className="mb-2 text-[11px] font-semibold uppercase text-zinc-500">Workspace</h2>
        <p>{workspace.name}</p>
        <p className="truncate text-zinc-500">{workspace.rootPath}</p>
      </section>
      <section className="mb-5">
        <h2 className="mb-2 text-[11px] font-semibold uppercase text-zinc-500">Git</h2>
        <p>{snapshot.gitBranch ?? 'No repository detected'}</p>
        <p>{snapshot.gitDirty ? 'Dirty' : 'Clean'}</p>
      </section>
      <section className="mb-5">
        <h2 className="mb-2 text-[11px] font-semibold uppercase text-zinc-500">Ports</h2>
        <p>{snapshot.activePorts.length ? snapshot.activePorts.join(', ') : 'No active ports'}</p>
      </section>
      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase text-zinc-500">Sessions</h2>
        {snapshot.sessionSummaries.map((summary) => (
          <div key={summary.paneId} className="mb-1 rounded bg-zinc-900 px-2 py-1">
            <div>{summary.shellType}</div>
            <div className="text-zinc-500">{summary.reason ?? summary.status}</div>
          </div>
        ))}
      </section>
    </aside>
  );
}
```

```ts
// src/hooks/useKeyboardShortcuts.ts
import { useEffect } from 'react';

export function useKeyboardShortcuts(bindings: Record<string, () => void>) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = `${event.ctrlKey ? 'Ctrl+' : ''}${event.shiftKey ? 'Shift+' : ''}${event.key}`;
      const handler = bindings[key];
      if (handler) {
        event.preventDefault();
        handler();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bindings]);
}
```

- [ ] **Step 4: Update `App.tsx` to use folder picking and keyboard actions**

```tsx
import { open } from '@tauri-apps/plugin-dialog';
import { Sidebar } from './components/Sidebar';
import { WorkspaceTabs } from './components/WorkspaceTabs';
import { LayoutRenderer } from './components/LayoutRenderer';
import { useAppStore } from './store/appStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';

function App() {
  const workspaces = useAppStore((state) => state.workspaces);
  const activeWorkspaceId = useAppStore((state) => state.activeWorkspaceId);
  const createWorkspace = useAppStore((state) => state.createWorkspace);
  const setActiveWorkspace = useAppStore((state) => state.setActiveWorkspace);
  const splitPane = useAppStore((state) => state.splitPane);
  const closePane = useAppStore((state) => state.closePane);
  const focusNextPane = useAppStore((state) => state.focusNextPane);
  const focusNextWorkspace = useAppStore((state) => state.focusNextWorkspace);
  const focusPreviousWorkspace = useAppStore((state) => state.focusPreviousWorkspace);
  const workspaceHasAttention = useAppStore((state) => state.workspaceHasAttention);

  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId);

  useKeyboardShortcuts({
    'Ctrl+Shift+_': () => {
      if (activeWorkspace) splitPane(activeWorkspace.id, activeWorkspace.activePaneId, 'vertical');
    },
    'Ctrl+Shift+|': () => {
      if (activeWorkspace) splitPane(activeWorkspace.id, activeWorkspace.activePaneId, 'horizontal');
    },
    'Ctrl+w': () => {
      if (activeWorkspace) closePane(activeWorkspace.id, activeWorkspace.activePaneId);
    },
    'Ctrl+]': () => {
      if (activeWorkspace) focusNextPane(activeWorkspace.id);
    },
    'Ctrl+Tab': () => focusNextWorkspace(),
    'Ctrl+Shift+Tab': () => focusPreviousWorkspace(),
  });

  const handleCreateWorkspace = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === 'string') createWorkspace(selected);
  };

  if (!activeWorkspace) {
    return (
      <div className="flex h-screen items-center justify-center bg-black text-zinc-300">
        <button
          onClick={handleCreateWorkspace}
          className="rounded-md border border-zinc-800 px-4 py-2"
        >
          Create Workspace
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-black text-zinc-300">
      <Sidebar workspace={activeWorkspace} />
      <div className="flex min-w-0 flex-1 flex-col">
        <WorkspaceTabs
          workspaces={workspaces.map((workspace) => ({
            id: workspace.id,
            name: workspace.name,
            active: workspace.id === activeWorkspaceId,
            hasAttention: workspaceHasAttention(workspace.id),
          }))}
          onSelect={setActiveWorkspace}
          onCreate={handleCreateWorkspace}
        />
        <div className="flex-1 overflow-hidden p-1">
          <LayoutRenderer node={activeWorkspace.layoutTree} workspaceId={activeWorkspace.id} />
        </div>
      </div>
    </div>
  );
}

export default App;
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run test -- src/components/WorkspaceTabs.test.tsx`  
Expected: PASS with attention dot rendered.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/components/WorkspaceTabs.tsx src/components/Sidebar.tsx src/hooks/useKeyboardShortcuts.ts src/components/WorkspaceTabs.test.tsx src/App.tsx
git commit -m "feat: add workspace shell UI"
```

### Task 4: Implement Recursive Split Rendering, Resize Handles, and Active Pane Frames

**Files:**
- Modify: `src/components/LayoutRenderer.tsx`
- Create: `src/components/ResizeHandle.tsx`
- Modify: `src/components/PaneContainer.tsx`
- Create: `src/components/LayoutRenderer.test.tsx`

- [ ] **Step 1: Write failing renderer test**

```tsx
import { render, screen } from '@testing-library/react';
import { LayoutRenderer } from './LayoutRenderer';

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- src/components/LayoutRenderer.test.tsx`  
Expected: FAIL because `LayoutRenderer` does not accept `workspaceId` and does not render a separator.

- [ ] **Step 3: Implement resize-aware renderer**

```tsx
// src/components/ResizeHandle.tsx
export function ResizeHandle({
  direction,
  onDrag,
}: {
  direction: 'horizontal' | 'vertical';
  onDrag: (ratioDelta: number) => void;
}) {
  return (
    <div
      role="separator"
      onMouseDown={(event) => {
        const start = direction === 'horizontal' ? event.clientX : event.clientY;
        const onMove = (moveEvent: MouseEvent) => {
          const current = direction === 'horizontal' ? moveEvent.clientX : moveEvent.clientY;
          onDrag((current - start) / 600);
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      }}
      className={`${direction === 'horizontal' ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'} bg-zinc-800 hover:bg-blue-500`}
    />
  );
}
```

```tsx
// src/components/LayoutRenderer.tsx
import { LayoutNode } from '../types';
import { useAppStore } from '../store/appStore';
import { PaneContainer } from './PaneContainer';
import { ResizeHandle } from './ResizeHandle';
import { TerminalPane } from './TerminalPane';

export function LayoutRenderer({
  workspaceId,
  node,
}: {
  workspaceId: string;
  node: LayoutNode;
}) {
  const updateSplitRatio = useAppStore((state) => state.updateSplitRatio);

  if (node.kind === 'pane') {
    return (
      <PaneContainer workspaceId={workspaceId} paneId={node.paneId}>
        <TerminalPane workspaceId={workspaceId} paneId={node.paneId} />
      </PaneContainer>
    );
  }

  return (
    <div className={`flex h-full w-full ${node.direction === 'horizontal' ? 'flex-row' : 'flex-col'}`}>
      <div style={{ flex: node.ratio }} className="min-h-0 min-w-0">
        <LayoutRenderer workspaceId={workspaceId} node={node.first} />
      </div>
      <ResizeHandle
        direction={node.direction}
        onDrag={(delta) => updateSplitRatio(workspaceId, node.id, node.ratio + delta)}
      />
      <div style={{ flex: 1 - node.ratio }} className="min-h-0 min-w-0">
        <LayoutRenderer workspaceId={workspaceId} node={node.second} />
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Update pane frame styling**

```tsx
// src/components/PaneContainer.tsx
import { useAppStore } from '../store/appStore';

export function PaneContainer({
  workspaceId,
  paneId,
  children,
}: {
  workspaceId: string;
  paneId: string;
  children: React.ReactNode;
}) {
  const workspace = useAppStore((state) => state.workspaces.find((item) => item.id === workspaceId)!);
  const pane = workspace.panes[paneId];
  const isActive = workspace.activePaneId === paneId;
  const setPaneShellType = useAppStore((state) => state.setPaneShellType);

  const frameClass =
    pane.status === 'needs_input'
      ? 'ring-2 ring-blue-400 shadow-[0_0_0_1px_rgba(96,165,250,0.5)]'
      : isActive
      ? 'border-zinc-400'
      : 'border-zinc-800';

  return (
    <div className={`flex h-full w-full flex-col border bg-black ${frameClass}`}>
      <div className="flex h-7 items-center border-b border-inherit px-2 text-[11px] uppercase tracking-wide">
        <select
          value={pane.shellType}
          onChange={(event) => setPaneShellType(workspaceId, paneId, event.target.value as 'powershell' | 'cmd')}
          className="mr-2 rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5 text-[10px]"
        >
          <option value="powershell">PowerShell</option>
          <option value="cmd">CMD</option>
        </select>
        {pane.statusReason && <span className="ml-2 truncate text-zinc-500">{pane.statusReason}</span>}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run test -- src/components/LayoutRenderer.test.tsx`  
Expected: PASS with separator rendered and no prop-type/runtime errors.

- [ ] **Step 6: Commit**

```bash
git add src/components/LayoutRenderer.tsx src/components/ResizeHandle.tsx src/components/PaneContainer.tsx src/components/LayoutRenderer.test.tsx
git commit -m "feat: add recursive split resize UI"
```

### Task 5: Add Frontend Terminal Pane and Tauri Bridge

**Files:**
- Create: `src/components/TerminalPane.tsx`
- Create: `src/lib/tauri.ts`
- Modify: `src/store/appStore.ts`

- [ ] **Step 1: Write failing terminal bridge test**

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTerminalBridge } from '../lib/tauri';

describe('createTerminalBridge', () => {
  it('calls invoke with workspace and pane identifiers', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const bridge = createTerminalBridge(invoke as never);

    await bridge.spawnPaneSession('workspace-1', 'pane-1', 'powershell');

    expect(invoke).toHaveBeenCalledWith('spawn_pane_session', {
      workspaceId: 'workspace-1',
      paneId: 'pane-1',
      shellType: 'powershell',
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- src/lib/tauri.ts`  
Expected: FAIL because `createTerminalBridge` does not exist.

- [ ] **Step 3: Implement the typed bridge**

```ts
// src/lib/tauri.ts
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ShellType } from '../types';

export function createTerminalBridge(invokeImpl = tauriInvoke) {
  return {
    spawnPaneSession(workspaceId: string, paneId: string, shellType: ShellType) {
      return invokeImpl('spawn_pane_session', { workspaceId, paneId, shellType });
    },
    writePaneInput(paneId: string, data: string) {
      return invokeImpl('write_pane_input', { paneId, data });
    },
    subscribePaneOutput(paneId: string, callback: (data: string) => void) {
      return listen<string>(`pane-output:${paneId}`, (event) => callback(event.payload));
    },
  };
}

export const terminalBridge = createTerminalBridge();
```

```tsx
// src/components/TerminalPane.tsx
import { useEffect, useRef } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';
import { terminalBridge } from '../lib/tauri';
import { useAppStore } from '../store/appStore';

export function TerminalPane({
  workspaceId,
  paneId,
}: {
  workspaceId: string;
  paneId: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shellType = useAppStore((state) => state.workspaces.find((workspace) => workspace.id === workspaceId)!.panes[paneId].shellType);

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      fontFamily: 'ui-monospace, SFMono-Regular, monospace',
      fontSize: 12,
      theme: { background: '#000000' },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    fitAddon.fit();

    terminalBridge.spawnPaneSession(workspaceId, paneId, shellType);
    const unsubPromise = terminalBridge.subscribePaneOutput(paneId, (data) => term.write(data));

    term.onData((data) => {
      void terminalBridge.writePaneInput(paneId, data);
    });

    return () => {
      term.dispose();
      void unsubPromise.then((unsub) => unsub());
    };
  }, [workspaceId, paneId, shellType]);

  return <div ref={containerRef} className="h-full w-full" />;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test -- src/lib/tauri.ts`  
Expected: PASS with `spawn_pane_session` invocation covered.

- [ ] **Step 5: Commit**

```bash
git add src/components/TerminalPane.tsx src/lib/tauri.ts src/store/appStore.ts
git commit -m "feat: add terminal frontend bridge"
```

### Task 6: Implement Rust Models, Persistence, and PTY Session Commands

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Create: `src-tauri/src/models.rs`
- Create: `src-tauri/src/persistence.rs`
- Create: `src-tauri/src/session.rs`
- Create: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 1: Write failing Rust persistence test**

```rust
#[cfg(test)]
mod tests {
    use crate::models::PersistedAppState;
    use crate::persistence::save_state_to_path;

    #[test]
    fn writes_and_reads_app_state_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");
        let state = PersistedAppState::default();

        save_state_to_path(&path, &state).unwrap();
        let restored = crate::persistence::load_state_from_path(&path).unwrap();

        assert_eq!(restored.workspaces.len(), 0);
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd src-tauri && cargo test writes_and_reads_app_state_json`  
Expected: FAIL because models and persistence modules do not exist.

- [ ] **Step 3: Add backend crates**

```toml
[dependencies]
axum = "0.7"
git2 = "0.19"
netstat2 = "0.11"
portable-pty = "0.8"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tauri = { version = "2", features = [] }
tauri-plugin-dialog = "2"
tauri-plugin-opener = "2"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "sync", "time"] }
uuid = { version = "1", features = ["v4", "serde"] }

[dev-dependencies]
tempfile = "3"
```

- [ ] **Step 4: Implement backend models and persistence**

```rust
// src-tauri/src/models.rs
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PersistedAppState {
    pub workspaces: Vec<PersistedWorkspace>,
    pub active_workspace_id: Option<String>,
    pub next_workspace_number: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedWorkspace {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub layout_tree: serde_json::Value,
    pub panes: HashMap<String, PersistedPane>,
    pub active_pane_id: String,
    pub sidebar_snapshot: SidebarSnapshot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedPane {
    pub id: String,
    pub shell_type: String,
    pub title: String,
    pub status: String,
    pub status_reason: Option<String>,
    pub cwd: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SidebarSnapshot {
    pub root_path: String,
    pub git_branch: Option<String>,
    pub git_dirty: bool,
    pub active_ports: Vec<u16>,
    pub session_summaries: Vec<SessionSummary>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SessionSummary {
    pub pane_id: String,
    pub shell_type: String,
    pub status: String,
    pub reason: Option<String>,
}
```

```rust
// src-tauri/src/persistence.rs
use crate::models::PersistedAppState;
use std::{fs, path::Path};

pub fn load_state_from_path(path: &Path) -> Result<PersistedAppState, String> {
    if !path.exists() {
        return Ok(PersistedAppState::default());
    }

    let json = fs::read_to_string(path).map_err(|err| err.to_string())?;
    serde_json::from_str(&json).map_err(|err| err.to_string())
}

pub fn save_state_to_path(path: &Path, state: &PersistedAppState) -> Result<(), String> {
    let json = serde_json::to_string_pretty(state).map_err(|err| err.to_string())?;
    fs::write(path, json).map_err(|err| err.to_string())
}
```

- [ ] **Step 5: Implement PTY session manager and Tauri commands**

```rust
// src-tauri/src/session.rs
use portable_pty::{CommandBuilder, NativePtySystem, PtySize, PtySystem};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};

pub struct SessionHandle {
    pub writer: Box<dyn Write + Send>,
}

#[derive(Default, Clone)]
pub struct SessionManager {
    inner: Arc<Mutex<HashMap<String, SessionHandle>>>,
}

impl SessionManager {
    pub fn spawn(&self, pane_id: &str, shell_type: &str) -> Result<Box<dyn Read + Send>, String> {
        let pty = NativePtySystem::default();
        let pair = pty
            .openpty(PtySize {
                rows: 30,
                cols: 120,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|err| err.to_string())?;

        let shell = match shell_type {
            "cmd" => "cmd.exe",
            _ => "powershell.exe",
        };

        pair.slave
            .spawn_command(CommandBuilder::new(shell))
            .map_err(|err| err.to_string())?;

        let reader = pair.master.try_clone_reader().map_err(|err| err.to_string())?;
        let writer = pair.master.take_writer().map_err(|err| err.to_string())?;

        self.inner.lock().unwrap().insert(
            pane_id.to_string(),
            SessionHandle { writer },
        );

        Ok(reader)
    }

    pub fn write(&self, pane_id: &str, data: &str) -> Result<(), String> {
        let mut guard = self.inner.lock().unwrap();
        let handle = guard.get_mut(pane_id).ok_or_else(|| "pane session not found".to_string())?;
        handle.writer.write_all(data.as_bytes()).map_err(|err| err.to_string())
    }
}
```

```rust
// src-tauri/src/commands.rs
use crate::session::SessionManager;
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub fn spawn_pane_session(
    app: AppHandle,
    session_manager: State<'_, SessionManager>,
    workspace_id: String,
    pane_id: String,
    shell_type: String,
) -> Result<(), String> {
    let mut reader = session_manager.spawn(&pane_id, &shell_type)?;
    std::thread::spawn(move || {
        let mut buf = [0_u8; 2048];
        while let Ok(count) = reader.read(&mut buf) {
            if count == 0 {
                break;
            }
            let chunk = String::from_utf8_lossy(&buf[..count]).to_string();
            let _ = app.emit(&format!("pane-output:{pane_id}"), chunk);
        }
    });

    let _ = workspace_id;
    Ok(())
}

#[tauri::command]
pub fn write_pane_input(
    session_manager: State<'_, SessionManager>,
    pane_id: String,
    data: String,
) -> Result<(), String> {
    session_manager.write(&pane_id, &data)
}
```

- [ ] **Step 6: Wire modules into `lib.rs`**

```rust
mod commands;
mod models;
mod persistence;
mod session;

use session::SessionManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SessionManager::default())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::spawn_pane_session,
            commands::write_pane_input,
            commands::load_persisted_state,
            commands::save_persisted_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `cd src-tauri && cargo test writes_and_reads_app_state_json`  
Expected: PASS with persistence round-trip green.

- [ ] **Step 8: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/models.rs src-tauri/src/persistence.rs src-tauri/src/session.rs src-tauri/src/commands.rs src-tauri/src/lib.rs
git commit -m "feat: add backend session and persistence services"
```

### Task 7: Add Local Control API and Workspace Observers

**Files:**
- Create: `src-tauri/src/control_api.rs`
- Create: `src-tauri/src/observers.rs`
- Modify: `src-tauri/src/models.rs`
- Modify: `src-tauri/src/lib.rs`

- [ ] **Step 1: Write failing API payload validation test**

```rust
#[cfg(test)]
mod tests {
    use super::PaneStatusPayload;

    #[test]
    fn rejects_unknown_status_values() {
        let payload = serde_json::from_str::<PaneStatusPayload>(r#"{"status":"broken"}"#);
        assert!(payload.is_err());
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd src-tauri && cargo test rejects_unknown_status_values`  
Expected: FAIL because `PaneStatusPayload` does not exist.

- [ ] **Step 3: Implement the control API**

```rust
// src-tauri/src/control_api.rs
use axum::{extract::Path, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaneStatusKind {
    Idle,
    Running,
    NeedsInput,
}

#[derive(Debug, Deserialize)]
pub struct PaneStatusPayload {
    pub status: PaneStatusKind,
    pub reason: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct StateSummary {
    pub active_workspace_id: Option<String>,
    pub workspace_count: usize,
}

pub fn router() -> Router {
    Router::new()
        .route("/api/panes/:pane_id/status", post(set_pane_status))
        .route("/api/panes/:pane_id/focus", post(focus_pane))
        .route("/api/workspaces/:workspace_id/focus", post(focus_workspace))
        .route("/api/state/summary", get(state_summary))
}

async fn set_pane_status(Path(pane_id): Path<String>, Json(payload): Json<PaneStatusPayload>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "paneId": pane_id, "status": format!("{:?}", payload.status) }))
}

async fn focus_pane(Path(pane_id): Path<String>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "paneId": pane_id }))
}

async fn focus_workspace(Path(workspace_id): Path<String>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "workspaceId": workspace_id }))
}

async fn state_summary() -> Json<StateSummary> {
    Json(StateSummary {
        active_workspace_id: None,
        workspace_count: 0,
    })
}
```

- [ ] **Step 4: Implement observer snapshots**

```rust
// src-tauri/src/observers.rs
use crate::models::SidebarSnapshot;
use git2::Repository;
use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo};
use std::path::Path;

pub fn collect_sidebar_snapshot(root_path: &str) -> SidebarSnapshot {
    let git_branch = Repository::discover(root_path)
        .ok()
        .and_then(|repo| repo.head().ok())
        .and_then(|head| head.shorthand().map(|value| value.to_string()));

    let git_dirty = Repository::discover(root_path)
        .ok()
        .and_then(|repo| repo.statuses(None).ok())
        .map(|statuses| !statuses.is_empty())
        .unwrap_or(false);

    let active_ports = get_sockets_info(AddressFamilyFlags::IPV4, ProtocolFlags::TCP)
        .map(|sockets| {
            sockets
                .into_iter()
                .filter_map(|socket| match socket.protocol_socket_info {
                    ProtocolSocketInfo::Tcp(tcp) => Some(tcp.local_port),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default();

    SidebarSnapshot {
      root_path: root_path.to_string(),
      git_branch,
      git_dirty,
      active_ports,
      session_summaries: Vec::new(),
    }
}
```

- [ ] **Step 5: Start the API and observers in `lib.rs`**

```rust
mod control_api;
mod observers;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::async_runtime::spawn(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:41731").await.unwrap();
        axum::serve(listener, control_api::router()).await.unwrap();
    });

    tauri::Builder::default()
        .manage(SessionManager::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::spawn_pane_session,
            commands::write_pane_input,
            commands::load_persisted_state,
            commands::save_persisted_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd src-tauri && cargo test rejects_unknown_status_values`  
Expected: PASS with serde enum validation rejecting invalid status strings.

- [ ] **Step 7: Commit**

```bash
git add src-tauri/src/control_api.rs src-tauri/src/observers.rs src-tauri/src/models.rs src-tauri/src/lib.rs
git commit -m "feat: add local control api and observers"
```

### Task 8: Wire Persistence, Attention Sync, and Restore Flow End-to-End

**Files:**
- Modify: `src/store/appStore.ts`
- Modify: `src/lib/tauri.ts`
- Modify: `src/components/Sidebar.tsx`
- Modify: `src/components/WorkspaceTabs.tsx`
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/persistence.rs`
- Create: `src/store/appStore.restore.test.ts`

- [ ] **Step 1: Write failing restore test**

```ts
import { describe, expect, it } from 'vitest';
import { createAppStore } from './appStore';

describe('appStore restore', () => {
  it('restores open workspaces and active workspace id from persisted state', () => {
    const store = createAppStore({
      persistedState: {
        workspaces: [
          {
            id: 'workspace-1',
            name: 'Workspace 1',
            rootPath: 'C:/repo',
            layoutTree: { kind: 'pane', paneId: 'pane-1' },
            panes: {},
            activePaneId: 'pane-1',
            sidebarSnapshot: { rootPath: 'C:/repo', gitDirty: false, activePorts: [], sessionSummaries: [] },
            createdAt: '2026-04-20T00:00:00.000Z',
            updatedAt: '2026-04-20T00:00:00.000Z',
          },
        ],
        activeWorkspaceId: 'workspace-1',
        nextWorkspaceNumber: 2,
      },
    });

    expect(store.getState().activeWorkspaceId).toBe('workspace-1');
    expect(store.getState().workspaces).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test -- src/store/appStore.restore.test.ts`  
Expected: FAIL because `createAppStore` does not accept persisted bootstrap data.

- [ ] **Step 3: Add store hydration and backend sync methods**

```ts
// key additions inside src/store/appStore.ts
export interface PersistedFrontendState {
  workspaces: WorkspaceState[];
  activeWorkspaceId: string | null;
  nextWorkspaceNumber: number;
}

export const createAppStore = (options?: { persistedState?: PersistedFrontendState }) =>
  createStore<AppStoreState>((set, get) => ({
    workspaces: options?.persistedState?.workspaces ?? [],
    activeWorkspaceId: options?.persistedState?.activeWorkspaceId ?? null,
    nextWorkspaceNumber: options?.persistedState?.nextWorkspaceNumber ?? 1,
    hydrateFromBackend: async () => {
      const state = await terminalBridge.loadPersistedState();
      set(state);
    },
    persistToBackend: async () => {
      const { workspaces, activeWorkspaceId, nextWorkspaceNumber } = get();
      await terminalBridge.savePersistedState({ workspaces, activeWorkspaceId, nextWorkspaceNumber });
    },
    syncSidebarSnapshot: (workspaceId, snapshot) =>
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === workspaceId ? { ...workspace, sidebarSnapshot: snapshot } : workspace,
        ),
      })),
  }));
```

```ts
// additions inside src/lib/tauri.ts
loadPersistedState() {
  return invokeImpl('load_persisted_state');
},
savePersistedState(state: unknown) {
  return invokeImpl('save_persisted_state', { state });
},
subscribeSidebarSnapshot(callback: (payload: { workspaceId: string; snapshot: unknown }) => void) {
  return listen('workspace-sidebar-snapshot', (event) => callback(event.payload as never));
},
subscribeAttentionUpdate(callback: (payload: { workspaceId: string; paneId: string; status: string; reason?: string }) => void) {
  return listen('pane-status-updated', (event) => callback(event.payload as never));
},
```

- [ ] **Step 4: Persist and emit updates from Rust**

```rust
// additions inside src-tauri/src/commands.rs
#[tauri::command]
pub fn load_persisted_state() -> Result<PersistedAppState, String> {
    let path = app_state_path()?;
    load_state_from_path(&path)
}

#[tauri::command]
pub fn save_persisted_state(state: PersistedAppState) -> Result<(), String> {
    let path = app_state_path()?;
    save_state_to_path(&path, &state)
}

pub fn emit_pane_status_update(app: &AppHandle, workspace_id: &str, pane_id: &str, status: &str, reason: Option<&str>) {
    let _ = app.emit("pane-status-updated", serde_json::json!({
        "workspaceId": workspace_id,
        "paneId": pane_id,
        "status": status,
        "reason": reason,
    }));
}
```

- [ ] **Step 5: Run focused verification**

Run: `npm run test -- src/store/appStore.restore.test.ts`  
Expected: PASS with restored active workspace and tab list.

Run: `npm run build`  
Expected: PASS with no TypeScript errors.

Run: `cd src-tauri && cargo test`  
Expected: PASS for persistence and control API tests.

- [ ] **Step 6: Commit**

```bash
git add src/store/appStore.ts src/store/appStore.restore.test.ts src/lib/tauri.ts src/components/Sidebar.tsx src/components/WorkspaceTabs.tsx src-tauri/src/commands.rs src-tauri/src/persistence.rs src-tauri/src/lib.rs
git commit -m "feat: wire restore and attention sync"
```

### Task 9: Final Smoke Test and Contributor Docs Refresh

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Document current controls and API**

```md
## MVP Controls

- `Ctrl+Shift+-` split horizontally
- `Ctrl+Shift+\\` split vertically
- `Ctrl+Tab` next workspace
- `Ctrl+Shift+Tab` previous workspace

## Local API

- `POST /api/panes/:paneId/status`
- `POST /api/panes/:paneId/focus`
- `POST /api/workspaces/:workspaceId/focus`
- `GET /api/state/summary`
```

- [ ] **Step 2: Run full verification**

Run: `npm run test`  
Expected: PASS with all Vitest suites green.

Run: `npm run build`  
Expected: PASS with frontend bundle emitted.

Run: `cd src-tauri && cargo test`  
Expected: PASS with backend tests green.

Run: `npm run tauri dev`  
Expected: app opens, can create workspace, split panes, receive `needs_input` signal via API, and restore workspaces after restart.

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: add mvp usage notes"
```
