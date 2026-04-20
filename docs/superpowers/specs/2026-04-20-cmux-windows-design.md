# Cmux for Windows Design Specification

## 1. Project Overview
Cmux for Windows is a native desktop application designed to replicate and extend the functionality of the macOS-only `cmux` project. Its primary goal is to provide a highly optimized, context-aware terminal environment for developers utilizing AI coding agents (like Claude Code or Codex), solving the "context loss" problem when running multiple agent sessions simultaneously.

## 2. Technical Stack (The "Rust + Tauri + React" Route)
- **Frontend Framework:** React with TypeScript, providing a robust ecosystem for complex UI state management and componentization.
- **Styling:** Tailwind CSS for rapid, utility-first styling, enabling the creation of precise visual cues (like glowing borders) without writing custom CSS.
- **Application Shell:** Tauri v2. This choice is critical as it utilizes the native Windows Edge WebView2 engine instead of bundling Chromium (like Electron). This results in a significantly smaller application footprint and lower memory usage, aligning with the original `cmux` philosophy of being a lightweight, native-feeling tool.
- **Backend Core:** Rust. Rust provides memory safety and high performance for critical system-level tasks, such as managing pseudo-terminals (PTYs), monitoring file system changes (for Git status), and running local API servers.
- **Terminal Emulator:** `xterm.js` integrated within the React frontend, utilizing the WebGL addon for hardware-accelerated rendering capable of handling high-throughput terminal output smoothly.
- **Embedded Browser:** Tauri's WebView2 implementation, allowing for a side-by-side scriptable browser pane that AI agents can interact with.

## 3. Core Architecture & Data Flow
1. **Frontend (React):** Renders the UI grid (sidebar, split panes). Manages visual state (e.g., pane active/inactive, glowing notifications) via Zustand.
2. **Backend (Rust):**
    - **PTY Management:** Uses `portable-pty` to spawn and interact with shell processes (PowerShell, CMD, WSL) on Windows.
    - **System Observation:** Monitors the current working directory for Git repository status (branch, dirty/clean) and tracks active network ports.
    - **Inter-Process Communication (IPC):** Tauri's IPC mechanism bridges the React frontend and Rust backend. Keystrokes flow from React -> Tauri IPC -> Rust -> PTY. Terminal output flows from PTY -> Rust -> Tauri IPC -> React (`xterm.js`).
3. **The Control API:** A local HTTP/WebSocket server running in Rust provides an interface for external scripts or AI agents to control the UI (e.g., triggering notifications, navigating the embedded browser).

## 4. UI Layout & Pane Management
Instead of relying on heavy third-party docking libraries, the UI will utilize a custom, lightweight "Recursive Split Grid" system.
- **Pane Abstraction:** The layout is a tree structure managed in Zustand (e.g., `SplitHorizontal(TerminalPane, BrowserPane)`).
- **Flexibility:** Users can arbitrarily split the window horizontally or vertically using keyboard shortcuts (e.g., `Ctrl+Shift+D` / `Ctrl+Shift+R`), maintaining a clean, keyboard-centric workflow.
- **Visual Cues:** Each pane component (whether a terminal or browser) is wrapped in a container that listens to its state. When an AI agent signals it needs input, this container applies a glowing border effect (e.g., `ring-blue-500 ring-4 animate-pulse` via Tailwind).

## 5. AI State Detection (The "Notification Ring")
This is a core feature for managing multiple AI agents. The system will support a dual-trigger approach to detect when an agent is waiting for user input:

1. **Method 1: Terminal Output Filtering (The Native Way):**
   - The Rust backend will intercept the stdout stream from the PTY before sending it to the frontend.
   - It will scan for specific, pre-defined ANSI escape sequences or magic strings (e.g., standard OSC notification sequences or custom markers like `[AI_NEEDS_INPUT]`).
   - Upon detection, Rust sends an IPC event to React to activate the glowing border for that specific pane.
   - *Advantage:* Works transparently with tools that output these sequences natively.

2. **Method 2: Local API (The Modern Way):**
   - The Rust backend exposes a lightweight local HTTP server (e.g., listening on `localhost:PORT`).
   - AI agents or wrapper scripts can send a simple `POST` request (e.g., `POST /api/pane/{id}/status { "state": "needs_input" }`).
   - *Advantage:* Highly flexible; allows any external script, regardless of whether it prints to stdout, to reliably control the UI state.

## 6. Embedded Scriptable Browser
- A dedicated pane type that renders a web view (using Tauri's WebView2 integration).
- Crucially, this browser will be controllable via the Local API (defined in Section 5). AI agents can instruct the browser to navigate to specific URLs (e.g., a local development server) or extract DOM information, bridging the gap between terminal commands and web verification.

## 7. Global Sidebar
- A collapsible sidebar providing critical context at a glance.
- Displays information gathered by the Rust backend:
    - Current Git branch and working directory status (dirty/clean).
    - Active network ports (useful for seeing what development servers the AI has started).
    - An overview of active AI agent sessions and their status across all panes.

## 8. Development Roadmap
- **Phase 1 (MVP):** Rust PTY integration + React frontend with `xterm.js` + Basic Recursive Split Grid layout.
- **Phase 2:** Implement the Local API and Terminal Output Filtering for AI State Detection (Glowing Borders).
- **Phase 3:** Integrate the Embedded Browser pane via Tauri WebView2 and expose navigation controls to the API.
- **Phase 4:** Build the Global Sidebar with Git and Port monitoring logic in Rust.