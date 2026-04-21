import { useEffect } from 'react';
import { LayoutRenderer } from './components/LayoutRenderer';
import { LayoutGrid, Terminal, Globe, Settings, ChevronLeft, ChevronRight } from 'lucide-react';
import { BinaryLayoutNode, LayoutTree } from './types';
import { useAppStore } from './store/appStore';

const toLegacyLayoutTree = (node: BinaryLayoutNode): LayoutTree => {
  if (node.kind === 'pane') {
    return {
      id: node.paneId,
      type: 'terminal',
      status: 'idle',
    };
  }

  return {
    id: node.id,
    direction: node.direction,
    children: [toLegacyLayoutTree(node.first), toLegacyLayoutTree(node.second)],
  };
};

function App() {
  const workspaces = useAppStore((state) => state.workspaces);
  const activeWorkspaceId = useAppStore((state) => state.activeWorkspaceId);
  const createWorkspace = useAppStore((state) => state.createWorkspace);
  const activeWorkspace =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  useEffect(() => {
    if (!workspaces.length) {
      createWorkspace('C:/workspace');
    }
  }, [createWorkspace, workspaces.length]);

  if (!activeWorkspace) {
    return null;
  }

  const layout = toLegacyLayoutTree(activeWorkspace.layoutTree);

  return (
    <div className="w-screen h-screen flex flex-row bg-black text-zinc-400 font-sans selection:bg-blue-500/30">
      {/* Mini Sidebar */}
      <div className="w-12 border-r border-zinc-900 flex flex-col items-center py-4 gap-6 bg-zinc-950/50 flex-shrink-0">
        <div className="p-2 bg-blue-600/10 rounded-lg text-blue-500">
          <Terminal size={20} />
        </div>
        <div className="p-2 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer">
          <LayoutGrid size={20} />
        </div>
        <div className="p-2 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer">
          <Globe size={20} />
        </div>
        <div className="mt-auto p-2 hover:bg-zinc-900 rounded-lg transition-colors cursor-pointer">
          <Settings size={20} />
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Breadcrumb / Top Bar */}
        <div className="h-9 border-b border-zinc-900 flex items-center px-4 bg-zinc-950/30 gap-2 text-[11px] flex-shrink-0">
          <ChevronLeft size={14} className="text-zinc-600" />
          <ChevronRight size={14} className="text-zinc-600" />
          <div className="h-4 w-[1px] bg-zinc-800 mx-1" />
          <span className="opacity-60">cmux-windows</span>
          <span className="text-zinc-600">/</span>
          <span className="font-medium text-zinc-300">{activeWorkspace.name}</span>
          <div className="ml-auto flex items-center gap-4">
             <div className="flex items-center gap-1.5">
               <div className="w-1.5 h-1.5 rounded-full bg-green-500" />
               <span className="text-[10px] uppercase font-bold tracking-tighter">online</span>
             </div>
          </div>
        </div>

        {/* Layout Engine */}
        <div className="flex-1 p-1 bg-zinc-950 relative overflow-hidden">
          <LayoutRenderer node={layout} />
        </div>
      </div>
    </div>
  );
}

export default App;
