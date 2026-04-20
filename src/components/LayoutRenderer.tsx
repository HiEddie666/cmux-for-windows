import React from 'react';
import { LayoutTree, SplitNode } from '../types';
import { PaneContainer } from './PaneContainer';

interface Props {
  node: LayoutTree;
}

const isSplitNode = (node: LayoutTree): node is SplitNode => {
  return 'direction' in node;
};

export const LayoutRenderer: React.FC<Props> = ({ node }) => {
  if (isSplitNode(node)) {
    const isHorizontal = node.direction === 'horizontal';
    
    return (
      <div className={`flex flex-1 w-full h-full ${isHorizontal ? 'flex-row' : 'flex-col'}`}>
        {node.children.map((child, index) => (
          <React.Fragment key={child.id}>
            <div className="flex-1 min-h-0 min-w-0 relative">
              <LayoutRenderer node={child} />
            </div>
            {index < node.children.length - 1 && (
              <div 
                className={`${isHorizontal ? 'w-[1px] h-full' : 'h-[1px] w-full'} bg-zinc-800 flex-shrink-0`} 
              />
            )}
          </React.Fragment>
        ))}
      </div>
    );
  }

  // It's a Pane
  return (
    <PaneContainer pane={node}>
      {node.type === 'terminal' ? (
        <div className="w-full h-full flex items-center justify-center text-zinc-700 font-mono text-xs">
          Terminal Placeholder: {node.id}
        </div>
      ) : (
        <div className="w-full h-full flex items-center justify-center text-zinc-700 font-mono text-xs">
          Browser Placeholder: {node.id}
        </div>
      )}
    </PaneContainer>
  );
};
