# Cmux for Windows

Cmux for Windows is a Tauri desktop shell for managing multiple workspaces, pane splits, and lightweight local automation hooks from one app window. The current MVP focuses on keyboard-first workspace navigation, pane attention signals, and state restore across restarts.

## Current MVP

- Create a workspace from a local folder.
- Split the active pane into left/right or top/bottom layouts.
- Cycle workspaces and panes from the keyboard.
- Surface `needs_input` attention state in the UI and sidebar snapshot data.
- Restore persisted workspaces when the app restarts.

## MVP Controls

These shortcuts are active after the control-state bridge finishes bootstrapping:

- `Ctrl+Shift+-` split horizontally (top/bottom)
- `Ctrl+Shift+\` split vertically (left/right)
- `Ctrl+Tab` next workspace
- `Ctrl+Shift+Tab` previous workspace
- `Ctrl+]` next pane
- `Ctrl+W` close active pane when more than one pane is open

## Local API

When the Tauri host successfully binds the local control API, it listens on `http://127.0.0.1:41731`.

### Endpoints

- `POST /api/panes/:paneId/status`
- `POST /api/panes/:paneId/focus`
- `POST /api/workspaces/:workspaceId/focus`
- `GET /api/state/summary`

### Example payloads

Set pane status, including `needs_input`:

```bash
curl -X POST http://127.0.0.1:41731/api/panes/<pane-id>/status \
  -H 'content-type: application/json' \
  -d '{"status":"needs_input","reason":"approve command"}'
```

Focus a pane:

```bash
curl -X POST http://127.0.0.1:41731/api/panes/<pane-id>/focus
```

Focus a workspace:

```bash
curl -X POST http://127.0.0.1:41731/api/workspaces/<workspace-id>/focus
```

Read the current summary:

```bash
curl http://127.0.0.1:41731/api/state/summary
```

The summary response includes:

```json
{
  "activeWorkspaceId": "workspace-1",
  "workspaceCount": 1
}
```

## Development

- `npm run dev` starts the Vite frontend on port `1420`.
- `npm run test` runs the Vitest suite.
- `npm run build` runs TypeScript compilation and produces the frontend bundle.
- `npm run tauri dev` launches the desktop app with the Rust host.
- `npm run tauri build` creates a production desktop build.
- `cd src-tauri && cargo test` runs the Rust test suite.
- `cd src-tauri && cargo fmt --check` verifies Rust formatting.

## Smoke Test Checklist

The current manual smoke path for `npm run tauri dev` is:

1. App window opens and finishes restoring control state.
2. Create a workspace from a local folder.
3. Split panes with `Ctrl+Shift+-` and `Ctrl+Shift+\`.
4. Send a `needs_input` update through `POST /api/panes/:paneId/status`.
5. Restart the app and confirm the workspace is restored.
