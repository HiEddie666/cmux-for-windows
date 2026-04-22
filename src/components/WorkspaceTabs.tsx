import { Plus } from 'lucide-react';

export interface WorkspaceTabItem {
  id: string;
  name: string;
  hasAttention: boolean;
  active: boolean;
}

interface WorkspaceTabsProps {
  workspaces: WorkspaceTabItem[];
  onSelect: (id: string) => void;
  onCreate: () => void | Promise<void>;
}

export function WorkspaceTabs({ workspaces, onSelect, onCreate }: WorkspaceTabsProps) {
  return (
    <div className="flex h-14 items-center gap-2 border-b border-zinc-900/80 bg-zinc-950/80 px-3">
      <div role="tablist" className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1 pt-1">
        {workspaces.map((workspace) => (
          <button
            key={workspace.id}
            type="button"
            role="tab"
            aria-selected={workspace.active}
            onClick={() => onSelect(workspace.id)}
            className={[
              'group relative inline-flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition',
              workspace.active
                ? 'border-blue-500/40 bg-blue-500/10 text-zinc-100 shadow-[0_0_0_1px_rgba(59,130,246,0.12)]'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-200',
            ].join(' ')}
          >
            <span className="truncate font-medium tracking-[0.16em] uppercase">{workspace.name}</span>
            {workspace.hasAttention && (
              <span
                aria-label={`workspace-attention-${workspace.id}`}
                className="h-2 w-2 flex-shrink-0 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]"
              />
            )}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => void onCreate()}
        className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-medium uppercase tracking-[0.16em] text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-100"
      >
        <Plus size={14} />
        New Workspace
      </button>
    </div>
  );
}
