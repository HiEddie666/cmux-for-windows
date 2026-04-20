# Cmux for Windows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a native Windows terminal application optimized for AI coding agents with split panes, glowing notification rings, and an embedded scriptable browser using Tauri, Rust, and React.

**Architecture:** A Tauri v2 application where the Rust backend manages PTYs (`portable-pty`) and local APIs, while the React/TypeScript frontend renders the UI (split grid, xterm.js terminals, WebView2 browser) and manages state via Zustand.

**Tech Stack:** Rust, Tauri v2, React, TypeScript, xterm.js, Tailwind CSS, Zustand, portable-pty.

---

### Task 1: Project Scaffolding

**Files:**
- Create: `package.json`, `Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`
- Create: `src/App.tsx`, `src/main.tsx`, `src/index.css`
- Create: `tailwind.config.js`, `postcss.config.js`, `tsconfig.json`

- [ ] **Step 1: Scaffold Tauri Project**
  Run: `npm create tauri-app@latest . -- --template react-ts --manager npm`
  (Assume interactive prompts are bypassed or answered: app name "cmux-windows", identifier "com.manaflow.cmux")

- [ ] **Step 2: Install Frontend Dependencies**
  Run: `npm install xterm xterm-addon-webgl xterm-addon-fit zustand lucide-react`
  Run: `npm install -D tailwindcss postcss autoprefixer`

- [ ] **Step 3: Configure Tailwind CSS**
  Initialize: `npx tailwindcss init -p`
  Update `tailwind.config.js`:
  ```javascript
  /** @type {import('tailwindcss').Config} */
  export default {
    content: [
      "./index.html",
      "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
      extend: {},
    },
    plugins: [],
  }
  ```
  Update `src/styles.css` (or `index.css`):
  ```css
  @tailwind base;
  @tailwind components;
  @tailwind utilities;

  html, body, #root {
    @apply w-full h-full m-0 p-0 overflow-hidden bg-zinc-950 text-white;
  }
  ```

- [ ] **Step 4: Update Tauri Config for WebView2**
  Ensure `src-tauri/tauri.conf.json` has necessary permissions (we will refine this later, just basic setup for now).

- [ ] **Step 5: Commit**
  Run: `git add . && git commit -m "chore: initial tauri + react + tailwind scaffold"`

---

### Task 2: Zustand State Management (The Split Grid Tree)

**Files:**
- Create: `src/store/paneStore.ts`
- Create: `src/types.ts`

- [ ] **Step 1: Define Types**
  Create `src/types.ts`:
  ```typescript
  export type PaneType = 'terminal' | 'browser';
  export type PaneStatus = 'idle' | 'running' | 'needs_input';

  export interface Pane {
    id: string;
    type: PaneType;
    status: PaneStatus;
    url?: string; // For browser
  }

  export interface SplitNode {
    id: string;
    direction: 'horizontal' | 'vertical';
    children: (Pane | SplitNode)[];
  }

  export type LayoutTree = Pane | SplitNode;
  ```

- [ ] **Step 2: Create Zustand Store**
  Create `src/store/paneStore.ts`:
  ```typescript
  import { create } from 'zustand';
  import { LayoutTree, PaneStatus } from '../types';

  interface PaneState {
    layout: LayoutTree;
    activePaneId: string | null;
    setPaneStatus: (id: string, status: PaneStatus) => void;
    splitPane: (id: string, direction: 'horizontal' | 'vertical', newPaneType: 'terminal' | 'browser') => void;
    closePane: (id: string) => void;
  }

  export const usePaneStore = create<PaneState>((set) => ({
    layout: {
      id: 'root-pane-1',
      type: 'terminal',
      status: 'idle',
    },
    activePaneId: 'root-pane-1',
    setPaneStatus: (id, status) => set((state) => {
      // Helper function to recursively find and update a pane would go here
      // For brevity in the plan, assume a recursive clone & update logic.
      return { ...state }; // Placeholder for actual state update
    }),
    splitPane: (id, direction, newPaneType) => set((state) => {
      // Logic to find node by id and replace it with a SplitNode containing the old node and a new node
      return { ...state };
    }),
    closePane: (id) => set((state) => {
        return { ...state };
    })
  }));
  ```

- [ ] **Step 3: Commit**
  Run: `git add src/store/paneStore.ts src/types.ts && git commit -m "feat: setup zustand store for layout tree"`

---

### Task 3: Basic UI Layout Components (Recursive Renderer)

**Files:**
- Create: `src/components/LayoutRenderer.tsx`
- Create: `src/components/PaneContainer.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Create PaneContainer Component (The Glowing Border)**
  Create `src/components/PaneContainer.tsx`:
  ```tsx
  import React from 'react';
  import { Pane } from '../types';

  interface Props {
    pane: Pane;
    children: React.ReactNode;
  }

  export const PaneContainer: React.FC<Props> = ({ pane, children }) => {
    const isNeedsInput = pane.status === 'needs_input';
    const borderClass = isNeedsInput
      ? 'ring-4 ring-blue-500 animate-pulse border-transparent'
      : 'border-zinc-800';

    return (
      <div className={`w-full h-full flex flex-col border ${borderClass} transition-all duration-300`}>
        {/* Title bar placeholder */}
        <div className="h-6 bg-zinc-900 border-b border-zinc-800 text-xs flex items-center px-2 text-zinc-400">
          {pane.type === 'terminal' ? 'Terminal' : 'Browser'} - {pane.id}
        </div>
        <div className="flex-1 relative overflow-hidden">
          {children}
        </div>
      </div>
    );
  };
  ```

- [ ] **Step 2: Create LayoutRenderer (Recursive Grid)**
  Create `src/components/LayoutRenderer.tsx`:
  ```tsx
  import React from 'react';
  import { LayoutTree, Pane, SplitNode } from '../types';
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
        <div className={`w-full h-full flex ${isHorizontal ? 'flex-row' : 'flex-col'}`}>
          {node.children.map((child, index) => (
            <div key={child.id} className="flex-1 min-h-0 min-w-0">
              <LayoutRenderer node={child} />
            </div>
          ))}
        </div>
      );
    }

    // It's a Pane
    return (
      <PaneContainer pane={node}>
        {node.type === 'terminal' ? (
          <div className="text-white p-2">Terminal Placeholder {node.id}</div>
        ) : (
          <div className="text-white p-2">Browser Placeholder {node.id}</div>
        )}
      </PaneContainer>
    );
  };
  ```

- [ ] **Step 3: Update App.tsx**
  Modify `src/App.tsx`:
  ```tsx
  import { usePaneStore } from './store/paneStore';
  import { LayoutRenderer } from './components/LayoutRenderer';

  function App() {
    const layout = usePaneStore((state) => state.layout);

    return (
      <div className="w-screen h-screen flex flex-row bg-zinc-950">
        {/* Sidebar placeholder */}
        <div className="w-64 border-r border-zinc-800 flex-shrink-0 flex flex-col">
           <div className="p-4 text-zinc-400 text-sm font-bold uppercase tracking-wider border-b border-zinc-800">
             Cmux Workspace
           </div>
        </div>
        <div className="flex-1 h-full p-2">
           <LayoutRenderer node={layout} />
        </div>
      </div>
    );
  }

  export default App;
  ```

- [ ] **Step 4: Commit**
  Run: `git add src/components src/App.tsx && git commit -m "feat: implement recursive split grid and pane container"`

---

### Task 4: Rust PTY Backend Setup

**Files:**
- Modify: `src-tauri/Cargo.toml`
- Create: `src-tauri/src/pty.rs`
- Modify: `src-tauri/src/main.rs`

- [ ] **Step 1: Add Rust Dependencies**
  Run in `src-tauri`: `cargo add portable-pty uuid tauri-plugin-shell`
  (Assume we are using standard Tauri v2 commands setup).

- [ ] **Step 2: Create PTY Manager in Rust**
  Create `src-tauri/src/pty.rs` (Simplified MVP version):
  ```rust
  use portable_pty::{CommandBuilder, NativePtySystem, PtySize, PtySystem};
  use std::sync::{Arc, Mutex};
  use tauri::{AppHandle, Emitter};

  pub struct PtyManager {
      // In a real app, track multiple PTYs by ID.
      // For MVP plan, keeping it abstract.
  }

  #[tauri::command]
  pub fn spawn_pty(id: String, app_handle: AppHandle) -> Result<(), String> {
      let pty_system = NativePtySystem::default();
      let pair = pty_system.openpty(PtySize {
          rows: 24,
          cols: 80,
          pixel_width: 0,
          pixel_height: 0,
      }).map_err(|e| e.to_string())?;

      let mut cmd = CommandBuilder::new("powershell.exe");
      // cmd.cwd(...);

      let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;

      let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;

      // Spawn thread to read output and emit to Tauri frontend
      std::thread::spawn(move || {
          let mut buf = [0; 1024];
          while let Ok(n) = reader.read(&mut buf) {
              if n > 0 {
                  let output = buf[..n].to_vec();
                  // Emit event: "pty-output", payload: { id, data: output }
                  app_handle.emit(&format!("pty-output-{}", id), output).unwrap();
              }
          }
      });

      Ok(())
  }

  #[tauri::command]
  pub fn write_pty(id: String, data: String) -> Result<(), String> {
      // In reality, find the PTY master by ID and write to its writer.
      Ok(())
  }
  ```

- [ ] **Step 3: Register Commands in main.rs**
  Modify `src-tauri/src/main.rs`:
  ```rust
  mod pty;

  fn main() {
      tauri::Builder::default()
          .invoke_handler(tauri::generate_handler![
              pty::spawn_pty,
              pty::write_pty
          ])
          .run(tauri::generate_context!())
          .expect("error while running tauri application");
  }
  ```

- [ ] **Step 4: Commit**
  Run: `git add src-tauri && git commit -m "feat: setup basic portable-pty backend"`

---

### Task 5: Frontend Terminal Component (xterm.js)

**Files:**
- Create: `src/components/TerminalPane.tsx`
- Modify: `src/components/LayoutRenderer.tsx`

- [ ] **Step 1: Create Terminal Component**
  Create `src/components/TerminalPane.tsx`:
  ```tsx
  import React, { useEffect, useRef } from 'react';
  import { Terminal } from 'xterm';
  import { FitAddon } from 'xterm-addon-fit';
  import { WebglAddon } from 'xterm-addon-webgl';
  import 'xterm/css/xterm.css';
  import { invoke } from '@tauri-apps/api/core';
  import { listen } from '@tauri-apps/api/event';

  interface Props {
    id: string;
  }

  export const TerminalPane: React.FC<Props> = ({ id }) => {
    const terminalRef = useRef<HTMLDivElement>(null);
    const termInstance = useRef<Terminal | null>(null);

    useEffect(() => {
      if (!terminalRef.current) return;

      const term = new Terminal({
        theme: { background: '#09090b', foreground: '#fafafa' },
        fontFamily: 'Consolas, "Courier New", monospace',
      });
      const fitAddon = new FitAddon();
      term.loadAddon(fitAddon);

      term.open(terminalRef.current);
      fitAddon.fit();
      termInstance.current = term;

      try {
        const webglAddon = new WebglAddon();
        term.loadAddon(webglAddon);
      } catch (e) {
        console.warn("WebGL addon failed to load", e);
      }

      // Tell Rust to spawn PTY
      invoke('spawn_pty', { id }).catch(console.error);

      // Listen for output from Rust
      const unlisten = listen<number[]>(`pty-output-${id}`, (event) => {
        const data = new Uint8Array(event.payload);
        term.write(data);
      });

      // Send input to Rust
      term.onData((data) => {
        invoke('write_pty', { id, data }).catch(console.error);
      });

      const handleResize = () => fitAddon.fit();
      window.addEventListener('resize', handleResize);

      return () => {
        window.removeEventListener('resize', handleResize);
        term.dispose();
        unlisten.then(f => f());
      };
    }, [id]);

    return <div ref={terminalRef} className="w-full h-full overflow-hidden" />;
  };
  ```

- [ ] **Step 2: Update LayoutRenderer to use TerminalPane**
  Modify `src/components/LayoutRenderer.tsx` to replace `Terminal Placeholder`:
  ```tsx
  import { TerminalPane } from './TerminalPane';
  // ... inside LayoutRenderer (It's a Pane section):
  return (
    <PaneContainer pane={node}>
      {node.type === 'terminal' ? (
        <TerminalPane id={node.id} />
      ) : (
        <div className="text-white p-2">Browser Placeholder {node.id}</div>
      )}
    </PaneContainer>
  );
  ```

- [ ] **Step 3: Commit**
  Run: `git add src/components && git commit -m "feat: integrate xterm.js terminal component"`

---

### Task 6: API Server for AI State Detection (The Notification Ring)

**Files:**
- Create: `src-tauri/src/api_server.rs`
- Modify: `src-tauri/src/main.rs`
- Modify: `src-tauri/Cargo.toml`
- Modify: `src/App.tsx` (to listen for state changes)

- [ ] **Step 1: Add Axum Dependencies to Rust**
  Run in `src-tauri`: `cargo add axum tokio --features tokio/full`

- [ ] **Step 2: Create Local API Server**
  Create `src-tauri/src/api_server.rs`:
  ```rust
  use axum::{routing::post, Json, Router};
  use serde::Deserialize;
  use std::net::SocketAddr;
  use tauri::{AppHandle, Emitter};

  #[derive(Deserialize)]
  struct StatusPayload {
      status: String, // "needs_input" or "idle"
  }

  pub async fn run_server(app_handle: AppHandle) {
      let app = Router::new()
          .route("/api/pane/:id/status", post({
              let app_handle = app_handle.clone();
              move |axum::extract::Path(id): axum::extract::Path<String>, Json(payload): Json<StatusPayload>| {
                  let handle = app_handle.clone();
                  async move {
                      // Emit event to frontend
                      handle.emit("pane-status-change", serde_json::json!({
                          "id": id,
                          "status": payload.status
                      })).unwrap();
                      "OK"
                  }
              }
          }));

      let addr = SocketAddr::from(([127, 0, 0, 1], 45678));
      axum::Server::bind(&addr)
          .serve(app.into_make_service())
          .await
          .unwrap();
  }
  ```

- [ ] **Step 3: Start Server in Tauri Setup**
  Modify `src-tauri/src/main.rs`:
  ```rust
  mod pty;
  mod api_server;

  fn main() {
      tauri::Builder::default()
          .setup(|app| {
              let handle = app.handle().clone();
              tauri::async_runtime::spawn(async move {
                  api_server::run_server(handle).await;
              });
              Ok(())
          })
          .invoke_handler(tauri::generate_handler![
              pty::spawn_pty,
              pty::write_pty
          ])
          .run(tauri::generate_context!())
          .expect("error while running tauri application");
  }
  ```

- [ ] **Step 4: Frontend Listener for API Events**
  Modify `src/App.tsx` (add to a `useEffect`):
  ```tsx
  import { useEffect } from 'react';
  import { listen } from '@tauri-apps/api/event';
  import { usePaneStore } from './store/paneStore';

  // Inside App component:
  const setPaneStatus = usePaneStore(state => state.setPaneStatus);

  useEffect(() => {
    const unlisten = listen<{id: string, status: 'idle' | 'running' | 'needs_input'}>('pane-status-change', (event) => {
      setPaneStatus(event.payload.id, event.payload.status);
    });

    return () => {
      unlisten.then(f => f());
    };
  }, []);
  ```

- [ ] **Step 5: Commit**
  Run: `git add src-tauri src/App.tsx && git commit -m "feat: add local axum API server to control glowing borders"`

---

### Task 7: Embedded WebView2 Browser Component

**Files:**
- Create: `src/components/BrowserPane.tsx`
- Modify: `src/components/LayoutRenderer.tsx`

- [ ] **Step 1: Create BrowserPane Component**
  Create `src/components/BrowserPane.tsx`:
  ```tsx
  import React, { useState } from 'react';

  interface Props {
    id: string;
    initialUrl?: string;
  }

  export const BrowserPane: React.FC<Props> = ({ id, initialUrl = 'http://localhost:3000' }) => {
    const [url, setUrl] = useState(initialUrl);
    const [inputUrl, setInputUrl] = useState(initialUrl);

    const handleNavigate = (e: React.FormEvent) => {
      e.preventDefault();
      let navUrl = inputUrl;
      if (!navUrl.startsWith('http')) {
        navUrl = `http://${navUrl}`;
      }
      setUrl(navUrl);
    };

    return (
      <div className="w-full h-full flex flex-col bg-white">
        {/* Simple Address Bar */}
        <form onSubmit={handleNavigate} className="flex bg-zinc-200 p-1 border-b border-zinc-300">
          <input
            type="text"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            className="flex-1 px-2 py-1 text-sm bg-white border border-zinc-400 rounded text-black"
          />
          <button type="submit" className="ml-1 px-3 py-1 bg-zinc-300 hover:bg-zinc-400 text-black text-sm rounded">
            Go
          </button>
        </form>
        {/* Iframe as browser (Tauri WebView2 allows iframe to localhost easily) */}
        <iframe
          src={url}
          className="flex-1 w-full h-full border-none"
          sandbox="allow-scripts allow-same-origin allow-forms"
        />
      </div>
    );
  };
  ```

- [ ] **Step 2: Update LayoutRenderer**
  Modify `src/components/LayoutRenderer.tsx` to use `BrowserPane`:
  ```tsx
  import { BrowserPane } from './BrowserPane';
  // ...
  // Replace "Browser Placeholder" with:
  <BrowserPane id={node.id} initialUrl={node.url} />
  ```

- [ ] **Step 3: Commit**
  Run: `git add src/components && git commit -m "feat: implement basic embedded browser pane"`