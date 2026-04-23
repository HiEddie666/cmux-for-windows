import { useAppStore } from '../store/appStore';
import { BinaryLayoutNode } from '../types';
import { PaneContainer } from './PaneContainer';
import { TerminalPane } from './TerminalPane';
import { ResizeHandle } from './ResizeHandle';

interface LayoutRendererProps {
  workspaceId: string;
  node: BinaryLayoutNode;
}

const clampPercent = (value: number) => `${Math.max(20, Math.min(80, value * 100))}%`;

export function LayoutRenderer({ workspaceId, node }: LayoutRendererProps) {
  const updateSplitRatio = useAppStore((state) => state.updateSplitRatio);

  if (node.kind === 'pane') {
    return (
      <PaneContainer workspaceId={workspaceId} paneId={node.paneId}>
        <TerminalPane workspaceId={workspaceId} paneId={node.paneId} />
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
