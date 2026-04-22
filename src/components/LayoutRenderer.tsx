import { useAppStore } from '../store/appStore';
import { BinaryLayoutNode } from '../types';
import { PaneContainer } from './PaneContainer';
import { ResizeHandle } from './ResizeHandle';

interface LayoutRendererProps {
  workspaceId: string;
  node: BinaryLayoutNode;
}

const clampPercent = (value: number) => `${Math.max(20, Math.min(80, value * 100))}%`;

const renderPanePlaceholder = (workspaceId: string, paneId: string) => (
  <div className="flex h-full flex-col bg-[radial-gradient(circle_at_top,rgba(56,189,248,0.08),transparent_30%),linear-gradient(180deg,rgba(10,10,10,0.92),rgba(4,4,5,1))] p-4 font-mono text-[11px] text-zinc-500">
    <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3 text-[10px] uppercase tracking-[0.18em] text-zinc-600">
      <span>Terminal Host Pending</span>
      <span>{paneId}</span>
    </div>
    <div className="flex flex-1 flex-col justify-center gap-2">
      <p className="text-sm text-zinc-300">Pane ready for Task 5 terminal mount.</p>
      <p>
        <span className="text-zinc-600">workspace</span> {workspaceId}
      </p>
      <p>
        <span className="text-zinc-600">pane</span> {paneId}
      </p>
      <p className="text-zinc-600">Shell chrome, focus, and split-resize wiring are live.</p>
    </div>
  </div>
);

export function LayoutRenderer({ workspaceId, node }: LayoutRendererProps) {
  const updateSplitRatio = useAppStore((state) => state.updateSplitRatio);

  if (node.kind === 'pane') {
    return (
      <PaneContainer workspaceId={workspaceId} paneId={node.paneId}>
        {renderPanePlaceholder(workspaceId, node.paneId)}
      </PaneContainer>
    );
  }

  const isHorizontal = node.direction === 'horizontal';
  const firstTrack = clampPercent(node.ratio);
  const secondTrack = clampPercent(1 - node.ratio);

  return (
    <div
      className={[
        'grid h-full w-full min-h-0 min-w-0',
        isHorizontal ? 'grid-cols-[minmax(0,1fr)_10px_minmax(0,1fr)]' : 'grid-rows-[minmax(0,1fr)_10px_minmax(0,1fr)]',
      ].join(' ')}
      style={
        isHorizontal
          ? {
              gridTemplateColumns: `minmax(0, ${firstTrack}) 10px minmax(0, ${secondTrack})`,
            }
          : {
              gridTemplateRows: `minmax(0, ${firstTrack}) 10px minmax(0, ${secondTrack})`,
            }
      }
    >
      <div className="min-h-0 min-w-0 overflow-hidden">
        <LayoutRenderer workspaceId={workspaceId} node={node.first} />
      </div>
      <ResizeHandle
        direction={node.direction}
        ratio={node.ratio}
        onRatioChange={(nextRatio) => {
          updateSplitRatio(workspaceId, node.id, nextRatio);
        }}
      />
      <div className="min-h-0 min-w-0 overflow-hidden">
        <LayoutRenderer workspaceId={workspaceId} node={node.second} />
      </div>
    </div>
  );
}
