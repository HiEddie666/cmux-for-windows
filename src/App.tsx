import { useEffect, useState, type ReactNode } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { ChevronRight, Command, FolderOpen, PanelBottomDashed, PanelRightDashed, Rows3, X } from 'lucide-react';
import { LayoutRenderer } from './components/LayoutRenderer';
import { Sidebar } from './components/Sidebar';
import { WorkspaceTabs } from './components/WorkspaceTabs';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { loadPersistedState, subscribeToControlStateUpdates, syncControlState } from './lib/tauri';
import { startControlStateBridge, useAppStore } from './store/appStore';

const BROWSER_PREVIEW_WORKSPACE = 'browser://preview-workspace';

function ShortcutHint({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-black/30 px-3 py-1.5 text-[11px] uppercase tracking-[0.16em] text-zinc-500">
      {icon}
      <span>{label}</span>
    </div>
  );
}

function App() {
  const [controlBridgeReady, setControlBridgeReady] = useState(false);
  const workspaces = useAppStore((state) => state.workspaces);
  const activeWorkspaceId = useAppStore((state) => state.activeWorkspaceId);
  const controlApi = useAppStore((state) => state.controlApi);
  const createWorkspace = useAppStore((state) => state.createWorkspace);
  const setActiveWorkspace = useAppStore((state) => state.setActiveWorkspace);
  const splitPane = useAppStore((state) => state.splitPane);
  const closePane = useAppStore((state) => state.closePane);
  const focusNextPane = useAppStore((state) => state.focusNextPane);
  const focusNextWorkspace = useAppStore((state) => state.focusNextWorkspace);
  const focusPreviousWorkspace = useAppStore((state) => state.focusPreviousWorkspace);
  const workspaceHasAttention = useAppStore((state) => state.workspaceHasAttention);

  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;

  useEffect(() => {
    let stop: () => void = () => undefined;
    let disposed = false;

    void startControlStateBridge(useAppStore, {
      loadPersistedState,
      syncControlState,
      subscribeToControlStateUpdates,
    }).then((cleanup) => {
      if (disposed) {
        cleanup();
        return;
      }

      stop = cleanup;
      setControlBridgeReady(true);
    });

    return () => {
      disposed = true;
      stop();
    };
  }, []);

  useKeyboardShortcuts(
    {
      'Ctrl+Shift+_': () => {
        if (activeWorkspace) {
          splitPane(activeWorkspace.id, activeWorkspace.activePaneId, 'vertical');
        }
      },
      'Ctrl+Shift+|': () => {
        if (activeWorkspace) {
          splitPane(activeWorkspace.id, activeWorkspace.activePaneId, 'horizontal');
        }
      },
      'Ctrl+w': () => {
        if (activeWorkspace && Object.keys(activeWorkspace.panes).length > 1) {
          closePane(activeWorkspace.id, activeWorkspace.activePaneId);
        }
      },
      'Ctrl+]': () => {
        if (activeWorkspace) {
          focusNextPane(activeWorkspace.id);
        }
      },
      'Ctrl+Tab': () => {
        if (workspaces.length > 1) {
          focusNextWorkspace();
        }
      },
      'Ctrl+Shift+Tab': () => {
        if (workspaces.length > 1) {
          focusPreviousWorkspace();
        }
      },
    },
    controlBridgeReady,
  );

  if (!controlBridgeReady) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.14),transparent_35%),linear-gradient(180deg,#09090b_0%,#020617_100%)] px-6 text-zinc-100">
        <section className="w-full max-w-xl rounded-[28px] border border-zinc-800/80 bg-zinc-950/80 p-8 shadow-[0_30px_120px_rgba(2,6,23,0.8)] backdrop-blur">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/20 bg-sky-500/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.22em] text-sky-200">
            <FolderOpen size={14} />
            Workspace Shell
          </div>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight text-white">Restoring workspace state...</h1>
          <p className="mt-4 text-sm leading-6 text-zinc-400">
            Loading persisted workspaces and connecting the local control bridge before the UI becomes editable.
          </p>
        </section>
      </main>
    );
  }

  const handleCreateWorkspace = async () => {
    if (!isTauri()) {
      createWorkspace(BROWSER_PREVIEW_WORKSPACE);
      return;
    }

    const selected = await open({
      directory: true,
      multiple: false,
      title: 'Select workspace folder',
    });

    if (typeof selected === 'string') {
      createWorkspace(selected);
    }
  };

  if (!activeWorkspace) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.14),transparent_35%),linear-gradient(180deg,#09090b_0%,#020617_100%)] px-6 text-zinc-100">
        <section className="w-full max-w-2xl rounded-[28px] border border-zinc-800/80 bg-zinc-950/80 p-8 shadow-[0_30px_120px_rgba(2,6,23,0.8)] backdrop-blur">
          <div className="mb-10 inline-flex items-center gap-2 rounded-full border border-sky-500/20 bg-sky-500/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.22em] text-sky-200">
            <FolderOpen size={14} />
            Workspace Shell
          </div>
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-white">
            Start with a folder and keep the shell keyboard-first from the first pane.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-zinc-400">
            Create a workspace from a real directory, then use tab-level attention signals, sidebar summaries,
            and split shortcuts to move without touching the mouse.
          </p>
          {controlApi.status === 'degraded' && (
            <p className="mt-3 max-w-xl rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm leading-6 text-amber-100">
              Local control API degraded.
              {controlApi.message ? ` ${controlApi.message}` : ''}
            </p>
          )}
          {!isTauri() && (
            <p className="mt-3 max-w-xl text-sm leading-6 text-zinc-500">
              Browser preview mode uses a local mock workspace instead of the native folder picker.
            </p>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleCreateWorkspace()}
              className="inline-flex items-center gap-2 rounded-2xl bg-sky-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-300"
            >
              <FolderOpen size={16} />
              Create Workspace
            </button>
            <ShortcutHint icon={<PanelRightDashed size={14} />} label="Ctrl+Shift+|" />
            <ShortcutHint icon={<PanelBottomDashed size={14} />} label="Ctrl+Shift+_" />
            <ShortcutHint icon={<Rows3 size={14} />} label="Ctrl+]" />
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="flex h-screen overflow-hidden bg-[linear-gradient(180deg,#09090b_0%,#020617_100%)] text-zinc-200">
      <Sidebar workspace={activeWorkspace} />

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-zinc-900/80 bg-black/20 px-4 py-3">
          <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.18em] text-zinc-500">
            <span className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950/80 px-3 py-1.5 text-zinc-300">
              <Command size={13} />
              Cmux Windows
            </span>
            {controlApi.status === 'degraded' && (
              <span className="inline-flex items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-amber-100">
                Control API degraded
              </span>
            )}
            <ChevronRight size={12} />
            <span>{activeWorkspace.name}</span>
            <span className="ml-auto text-zinc-600">{activeWorkspace.rootPath}</span>
          </div>
        </header>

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

        <div className="flex items-center gap-2 border-b border-zinc-900/80 bg-zinc-950/50 px-4 py-2 text-[11px] uppercase tracking-[0.16em] text-zinc-500">
          <ShortcutHint icon={<PanelRightDashed size={12} />} label="Split V" />
          <ShortcutHint icon={<PanelBottomDashed size={12} />} label="Split H" />
          <ShortcutHint icon={<Rows3 size={12} />} label="Next Pane" />
          <ShortcutHint icon={<X size={12} />} label="Close Pane" />
        </div>

        <div className="flex-1 overflow-hidden p-2">
          <div className="h-full rounded-[24px] border border-zinc-900/80 bg-zinc-950/60 p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <LayoutRenderer workspaceId={activeWorkspace.id} node={activeWorkspace.layoutTree} />
          </div>
        </div>
      </section>
    </main>
  );
}

export default App;
