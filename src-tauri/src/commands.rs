use tauri::{AppHandle, State};

use crate::{
    models::{PersistedAppState, ShellType},
    persistence,
    session::{SessionManager, SpawnedPaneSession},
};

#[tauri::command]
pub fn spawn_pane_session(
    app: AppHandle,
    session_manager: State<'_, SessionManager>,
    workspace_id: String,
    pane_id: String,
    shell_type: ShellType,
) -> Result<SpawnedPaneSession, String> {
    session_manager
        .spawn_session(app, workspace_id, pane_id, shell_type)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn write_pane_input(
    session_manager: State<'_, SessionManager>,
    pane_id: String,
    data: String,
) -> Result<(), String> {
    session_manager
        .write_input(&pane_id, &data)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn close_pane_session(
    session_manager: State<'_, SessionManager>,
    pane_id: String,
) -> Result<(), String> {
    session_manager
        .close_session(&pane_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn load_persisted_state(app: AppHandle) -> Result<PersistedAppState, String> {
    persistence::load_state(&app).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn save_persisted_state(app: AppHandle, state: PersistedAppState) -> Result<(), String> {
    persistence::save_state(&app, &state).map_err(|error| error.to_string())
}
