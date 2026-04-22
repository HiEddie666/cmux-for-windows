mod commands;
mod models;
mod persistence;
mod session;

use commands::{load_persisted_state, save_persisted_state, spawn_pane_session, write_pane_input};
use session::SessionManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SessionManager::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            spawn_pane_session,
            write_pane_input,
            load_persisted_state,
            save_persisted_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use crate::models::PersistedAppState;
    use crate::persistence::save_state_to_path;

    #[test]
    fn writes_and_reads_app_state_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");
        let state = PersistedAppState::default();

        save_state_to_path(&path, &state).unwrap();
        let restored = crate::persistence::load_state_from_path(&path).unwrap();

        assert_eq!(restored.workspaces.len(), 0);
    }
}
