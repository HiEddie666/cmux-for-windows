import React from 'react';
import { Pane } from '../types';
import { useAppStore } from '../store/appStore';

interface Props {
  pane: Pane;
  children: React.ReactNode;
}

export const PaneContainer: React.FC<Props> = ({ pane, children }) => {
  const activeWorkspaceId = useAppStore((state) => state.activeWorkspaceId);
  const activePaneId = useAppStore((state) => {
    const workspace = state.workspaces.find((item) => item.id === state.activeWorkspaceId);
    return workspace?.activePaneId ?? null;
  });
  const setActivePane = useAppStore((state) => state.setActivePane);
  
  const isActive = activePaneId === pane.id;
  const isNeedsInput = pane.status === 'needs_input';
  
  const borderClass = isNeedsInput
    ? 'ring-2 ring-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.5)] animate-pulse z-10'
    : isActive
    ? 'border-zinc-500 z-10'
    : 'border-zinc-800';

  return (
    <div 
      className={`w-full h-full flex flex-col border transition-all duration-300 relative ${borderClass}`}
      onClick={() => {
        if (activeWorkspaceId) {
          setActivePane(activeWorkspaceId, pane.id);
        }
      }}
    >
      {/* Title bar */}
      <div className={`h-6 flex items-center px-2 text-[10px] font-medium uppercase tracking-wider select-none
        ${isActive ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-900 text-zinc-500'}
        border-b border-inherit transition-colors`}
      >
        <span className="flex-1 truncate">
          {pane.type} {pane.id}
        </span>
        {isNeedsInput && (
          <span className="flex h-2 w-2 rounded-full bg-blue-500 animate-ping ml-2" />
        )}
      </div>
      
      {/* Content Area */}
      <div className="flex-1 relative overflow-hidden bg-black">
        {children}
      </div>
    </div>
  );
};
