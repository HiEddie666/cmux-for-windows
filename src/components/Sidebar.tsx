import type { ReactNode } from 'react';
import { FolderTree, GitBranch, PlugZap, TerminalSquare } from 'lucide-react';
import { WorkspaceState } from '../types';

interface SidebarSectionProps {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}

function SidebarSection({ icon, title, children }: SidebarSectionProps) {
  return (
    <section className="rounded-2xl border border-zinc-900/80 bg-zinc-950/80 p-3">
      <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
        {icon}
        <span>{title}</span>
      </div>
      <div className="space-y-2 text-sm text-zinc-300">{children}</div>
    </section>
  );
}

function SidebarRow({ label, value, muted = false }: { label: string; value: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">{label}</span>
      <span className={muted ? 'text-right text-zinc-500' : 'text-right text-zinc-200'}>{value}</span>
    </div>
  );
}

export function Sidebar({ workspace }: { workspace: WorkspaceState }) {
  const snapshot = workspace.sidebarSnapshot;
  const observerError = snapshot.observationErrors?.[0];
  const gitStatus = !snapshot.lastObservedAt
    ? { branch: 'Not observed yet', state: 'Unknown', tone: 'text-zinc-500' }
    : observerError
    ? {
        branch: snapshot.gitBranch ?? 'Observer degraded',
        state: 'Observer degraded',
        tone: 'text-amber-300',
      }
    : !snapshot.gitBranch
    ? { branch: 'No repository', state: 'Not a repo', tone: 'text-zinc-500' }
    : snapshot.gitDirty
    ? { branch: snapshot.gitBranch, state: 'Dirty', tone: 'text-amber-300' }
    : { branch: snapshot.gitBranch, state: 'Clean', tone: 'text-emerald-300' };

  return (
    <aside className="flex w-80 flex-col gap-3 border-r border-zinc-900/80 bg-[linear-gradient(180deg,rgba(9,9,11,0.98),rgba(4,4,5,0.96))] p-3 text-zinc-300">
      <SidebarSection icon={<FolderTree size={14} />} title="Workspace">
        <SidebarRow label="Name" value={workspace.name} />
        <SidebarRow label="Root" value={<span className="break-all text-xs">{workspace.rootPath}</span>} muted />
        <SidebarRow label="Active Pane" value={workspace.activePaneId} muted />
      </SidebarSection>

      <SidebarSection icon={<GitBranch size={14} />} title="Git">
        <SidebarRow label="Branch" value={gitStatus.branch} muted={!snapshot.gitBranch} />
        <SidebarRow
          label="State"
          value={
            <span className={gitStatus.tone}>{gitStatus.state}</span>
          }
        />
        {observerError ? <p className="text-xs text-amber-200">{observerError}</p> : null}
      </SidebarSection>

      <SidebarSection icon={<PlugZap size={14} />} title="Ports">
        {snapshot.activePorts.length ? (
          <div className="flex flex-wrap gap-2">
            {snapshot.activePorts.map((port) => (
              <span
                key={port}
                className="rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-1 text-xs font-medium text-sky-200"
              >
                {port}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">No active ports</p>
        )}
      </SidebarSection>

      <SidebarSection icon={<TerminalSquare size={14} />} title="Sessions">
        {snapshot.sessionSummaries.length ? (
          <div className="space-y-2">
            {snapshot.sessionSummaries.map((summary) => (
              <div key={summary.paneId} className="rounded-xl border border-zinc-900 bg-black/40 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium uppercase tracking-[0.14em] text-zinc-200">{summary.shellType}</span>
                  <span
                    className={[
                      'rounded-full px-2 py-0.5 text-[11px] uppercase tracking-[0.14em]',
                      summary.status === 'needs_input'
                        ? 'bg-sky-500/15 text-sky-200'
                        : summary.status === 'running'
                        ? 'bg-emerald-500/15 text-emerald-200'
                        : 'bg-zinc-800 text-zinc-400',
                    ].join(' ')}
                  >
                    {summary.status}
                  </span>
                </div>
                <p className="mt-2 text-xs text-zinc-500">{summary.reason ?? `Pane ${summary.paneId}`}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">No session metadata yet</p>
        )}
      </SidebarSection>
    </aside>
  );
}
