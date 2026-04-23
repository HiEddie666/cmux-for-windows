import type { ChangeEvent, ReactNode } from 'react';
import { useAppStore } from '../store/appStore';
import { ShellType } from '../types';

interface PaneContainerProps {
  workspaceId: string;
  paneId: string;
  children: ReactNode;
}

const SHELL_OPTIONS: Array<{ label: string; value: ShellType }> = [
  { label: 'PowerShell', value: 'powershell' },
  { label: 'CMD', value: 'cmd' },
];

const STATUS_TONE: Record<string, string> = {
  idle: 'border-zinc-800 bg-zinc-900 text-zinc-400',
  running: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
  needs_input: 'border-sky-400/30 bg-sky-400/10 text-sky-100',
};

export function PaneContainer({ workspaceId, paneId, children }: PaneContainerProps) {
  const pane = useAppStore((state) => state.workspaces.find((item) => item.id === workspaceId)?.panes[paneId] ?? null);
  const activePaneId = useAppStore(
    (state) => state.workspaces.find((item) => item.id === workspaceId)?.activePaneId ?? null,
  );
  const setActivePane = useAppStore((state) => state.setActivePane);
  const setPaneShellType = useAppStore((state) => state.setPaneShellType);

  if (!pane) {
    return null;
  }

  const isActive = activePaneId === paneId;
  const isNeedsInput = pane.status === 'needs_input';
  const frameClass = isNeedsInput
    ? 'border-sky-400/70 shadow-[0_0_0_1px_rgba(56,189,248,0.18),0_0_28px_rgba(14,165,233,0.16)]'
    : isActive
    ? 'border-zinc-500/90 shadow-[0_0_0_1px_rgba(113,113,122,0.18)]'
    : 'border-zinc-900/80';
  const headerClass = isNeedsInput
    ? 'bg-sky-500/10 text-sky-50'
    : isActive
    ? 'bg-zinc-900/90 text-zinc-100'
    : 'bg-zinc-950/90 text-zinc-400';
  const statusLabel = pane.status.replace('_', ' ');
  const statusReason =
    pane.statusReason ?? (pane.status === 'needs_input' ? 'Waiting for confirmation.' : 'Session placeholder ready.');
  const isShellSwitchDisabled = Boolean(pane.sessionId) || pane.status === 'running' || pane.status === 'needs_input';

  const handleShellTypeChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setPaneShellType(workspaceId, paneId, event.target.value as ShellType);
  };

  return (
    <section
      data-pane-active={isActive}
      data-pane-status={pane.status}
      className={[
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-[20px] border bg-black/70 transition-all duration-150',
        frameClass,
      ].join(' ')}
      onClick={() => setActivePane(workspaceId, paneId)}
    >
      <header
        className={[
          'flex items-center gap-3 border-b border-inherit px-3 py-2 transition-colors duration-150',
          headerClass,
        ].join(' ')}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-semibold uppercase tracking-[0.2em]">{pane.title}</div>
          <div className="truncate text-[10px] uppercase tracking-[0.16em] text-zinc-500">{paneId}</div>
        </div>

        <label className="flex items-center gap-2 text-[10px] uppercase tracking-[0.18em] text-zinc-500">
          <span>Shell</span>
          <select
            aria-label={`Shell for ${paneId}`}
            value={pane.shellType}
            onChange={handleShellTypeChange}
            disabled={isShellSwitchDisabled}
            className="rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-200 outline-none transition focus:border-sky-400/60"
          >
            {SHELL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <span
          className={[
            'rounded-full border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.18em]',
            STATUS_TONE[pane.status],
          ].join(' ')}
        >
          {statusLabel}
        </span>
      </header>

      <div className="flex items-center gap-2 border-b border-zinc-900/80 bg-zinc-950/70 px-3 py-2 text-[10px] uppercase tracking-[0.16em] text-zinc-500">
        <span className="rounded-full border border-zinc-800 px-2 py-1 text-zinc-300">{pane.shellType}</span>
        <span className="truncate">{statusReason}</span>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </section>
  );
}
