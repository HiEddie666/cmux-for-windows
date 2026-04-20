# Cmux for Windows Design Specification

## 1. Product Definition
Cmux for Windows is not a pixel-for-pixel clone of the macOS `cmux` app. It is a Windows-native, `cmux`-inspired terminal workspace for AI coding agents. The product goal is to reduce context loss when running multiple agent sessions side by side, then jumping back to whichever one needs human input.

The first release should optimize for real Windows usability, not broad feature parity. That means a tight scope, predictable shell lifecycle, clear visual attention signals, and fast keyboard-first navigation.

## 2. Target Users and Core Job
Primary users are developers running CLI-based coding agents on Windows, especially:
- Claude Code
- Codex
- Gemini CLI

Core job to solve:
`Run several agent sessions in parallel, keep them organized by workspace, and immediately see which session now needs attention.`

## 3. Goals and Non-Goals
### Goals
- Native-feeling Windows desktop app built with `Tauri + Rust + React`
- Support multiple terminal panes per workspace
- Support multiple workspaces/tabs in one window
- Highlight panes and workspaces when an agent needs input
- Show workspace-level context: root path, git status, ports, session summary
- Persist workspace structure across app restarts

### Non-Goals for MVP
- No embedded browser pane
- No remote API for split/create/close pane
- No one-click agent launcher
- No named/saved workspaces beyond default numbering
- No full shell process restoration after restart
- No attempt to reproduce every macOS `cmux` interaction detail

## 4. MVP Scope
The MVP includes:
- Windows desktop app only
- Shell support for `PowerShell` and `CMD`
- Terminal-only panes
- Recursive pane splitting
- Draggable resize handles
- Keyboard-first pane and workspace control
- Multiple workspace tabs in one window
- One root folder per workspace, chosen manually when creating it
- Local control API for pane/workspace attention and focus
- Restore all open workspaces on restart

Each workspace owns:
- `rootPath`
- pane layout tree
- pane metadata
- active pane
- sidebar snapshot

Each workspace is independent. Switching tabs must not overwrite another workspace's layout or sidebar context.

## 5. Interaction Model
The main user flow is:
1. Open app
2. Create workspace and select root folder
3. Start with one terminal pane using `PowerShell`
4. Split panes and run agent CLIs manually
5. Agent or wrapper script calls local API to mark a pane as `needs_input`
6. User sees attention state in pane frame, workspace tab, and sidebar
7. User switches to that pane, handles the task, then clears or replaces the state
8. App restart restores workspaces, tabs, layout, ratios, and active pane selection

Interaction principles:
- Keyboard-first for split, focus, close, and workspace switching
- Mouse only for pane activation, workspace tab selection, and divider drag resize
- No complex right-click or docking system in MVP

Visual priority order:
1. `needs_input`
2. `active`
3. `running`
4. `idle`

`needs_input` must remain visible at two levels:
- pane level
- workspace tab level

This is required so users do not lose track of waiting agents after switching workspaces.

## 6. Architecture Overview
The system should be divided into five core modules.

### 6.1 Workspace Manager
Owns top-level application state:
- list of workspaces
- active workspace id
- workspace creation/close/switch
- default workspace naming (`Workspace 1`, `Workspace 2`, ...)
- restore of all persisted workspaces on startup

### 6.2 Layout Engine
Owns recursive split structure and resize ratios only. It must not know how shells work.

Recommended node model:
- `SplitNode { id, direction, ratio, first, second }`
- `PaneNode { paneId }`

Use a binary split tree, not arbitrary child arrays. Binary nodes make resize math, persistence, focus traversal, and layout updates much simpler.

### 6.3 Terminal Session Manager
Rust-owned service responsible for:
- spawning shell processes
- PTY/session lifecycle
- mapping `paneId -> sessionId`
- passing input/output between frontend and shell
- reporting shell exit or spawn failure

Each pane has one shell session. In MVP:
- pane created -> shell spawned
- pane closed -> shell terminated
- workspace switched -> shell keeps running
- app restarted -> old shell not resumed; a new empty session is created for restored pane UI

### 6.4 Workspace Observers
Rust-owned service that observes each workspace root folder and computes sidebar data:
- root path
- git branch
- git dirty/clean state
- active ports
- session summaries

Observation target is the workspace root, not whichever pane happens to be active. This keeps sidebar context stable.

### 6.5 Control API
Local HTTP API for external scripts or agents. The API is intentionally narrow in MVP.

Allowed operations:
- set pane status
- focus pane
- switch workspace

Disallowed in MVP:
- split pane
- create pane
- close pane
- execute arbitrary shell commands

## 7. Frontend Structure
Frontend should be split into four layers.

### 7.1 App Shell
Contains:
- workspace tabs
- global sidebar
- central layout canvas
- global keyboard shortcut bindings

### 7.2 Workspace View
Receives one workspace state and composes:
- layout tree
- pane metadata
- sidebar snapshot
- active pane state

### 7.3 Layout Components
Focused components such as:
- `SplitView`
- `ResizeHandle`
- `PaneFrame`

These components should manage layout, focus, and visual state only.

### 7.4 Terminal View
Each terminal pane hosts `xterm.js` and is responsible for:
- output rendering
- input forwarding
- focus behavior
- resize fit handling
- shell exit presentation

## 8. Sidebar Design
The MVP sidebar should include four fixed groups:

### Workspace
- workspace name
- root path
- active pane id

### Git
- branch
- dirty/clean state

### Ports
- active local ports

### Sessions
One line per pane:
- shell type
- pane status
- short reason text if present

The sidebar is a summary surface, not a primary interaction surface.

## 9. Pane Status Model
Pane status should remain simple:
- `idle`
- `running`
- `needs_input`

`needs_input` may include `reason` text. This is better than introducing many specialized status types in MVP because it preserves UI simplicity while still carrying useful context from the agent.

Examples:
- `needs_input` + `"approve git commit"`
- `needs_input` + `"tests failed"`
- `needs_input` + `"choose one option"`

## 10. Data Model and Persistence
Persist a single `AppState` containing:
- `workspaces[]`
- `activeWorkspaceId`
- `nextWorkspaceNumber`

Each `WorkspaceState` contains:
- `id`
- `name`
- `rootPath`
- `layoutTree`
- `panes`
- `activePaneId`
- `sidebarSnapshot`
- `createdAt`
- `updatedAt`

Each pane metadata record contains:
- `id`
- `workspaceId`
- `shellType`
- `title`
- `status`
- `statusReason?`
- `sessionId?`
- `cwd?`
- `createdAt`

Persist only structure and metadata:
- workspace tabs
- names
- layout tree
- split ratios
- pane metadata
- active workspace/pane
- sidebar snapshot

Do not persist:
- live PTY process handles
- full terminal scrollback history
- command execution continuity

Storage should start as a single JSON document in the Tauri app data directory. This keeps MVP simple and debuggable. Move to SQLite only if later requirements justify it.

## 11. Local API Design
Use `localhost` HTTP, bound only to `127.0.0.1`.

MVP endpoints:
- `POST /api/panes/:paneId/status`
  - body: `{ "status": "idle" | "running" | "needs_input", "reason"?: string }`
- `POST /api/panes/:paneId/focus`
- `POST /api/workspaces/:workspaceId/focus`

Optional but recommended read-only endpoint:
- `GET /api/state/summary`

That summary endpoint is useful for wrappers that need to discover current pane/workspace state before sending updates.

Security rules:
- local-only bind
- strict payload validation
- no remote network exposure
- no arbitrary command execution

## 12. Error Handling
Failure should degrade locally, not crash the app.

Examples:
- shell spawn failure -> pane shows error state and retry path
- pane not found in API -> `404`
- invalid status payload -> `400`
- observer failure -> sidebar field shows degraded state, app keeps running
- persistence load failure -> boot with clean default workspace rather than blocking startup

## 13. Testing Strategy
MVP testing should focus on risk, not raw coverage percentage.

### Frontend tests
- layout tree transforms
- resize ratio updates
- workspace switching
- pane status aggregation into workspace tab indicators

### Rust tests
- persistence read/write
- API payload validation
- session manager state transitions
- observer snapshot generation

### Integration smoke tests
- create workspace
- split pane
- resize pane
- mark pane `needs_input` through API
- confirm tab-level attention indicator updates
- restart app and confirm workspace/layout restoration

Critical behaviors that must be verified before calling MVP stable:
- split/resize never corrupt layout tree
- API updates correct pane/workspace state
- restart restoration works
- waiting agent state remains visible across workspace switches

## 14. Delivery Phases
### MVP
- multi-workspace terminal app
- recursive split + resize
- `PowerShell` and `CMD`
- sidebar observers
- local attention/focus API
- persistence of workspace structure

### V2
- named saved workspaces
- richer keyboard navigation
- more observer detail
- improved wrapper tooling for agent CLIs

### Later
- embedded browser pane
- broader agent automation
- deeper process/session recovery

## 15. Design Decision Summary
This design chooses `Windows AI workflow first` over strict `cmux` cloning.

That means:
- keep original spirit
- cut features that widen risk too early
- make workspaces first-class
- treat pane attention as core product value
- separate layout, sessions, observers, and control API into clean boundaries

Success for MVP is not "looks like mac cmux".

Success for MVP is:
`On Windows, running several Claude Code, Codex, and Gemini CLI sessions in one app is clearer and faster than juggling separate terminal windows.`
