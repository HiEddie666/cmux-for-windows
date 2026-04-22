mod commands;
mod control_api;
mod models;
mod observers;
mod persistence;
mod session;

use commands::{
    close_pane_session, load_persisted_state, save_persisted_state, spawn_pane_session,
    write_pane_input,
};
use control_api::LocalControlState;
use session::SessionManager;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let control_state = LocalControlState::default();
    let app = tauri::Builder::default()
        .manage(control_state.clone())
        .manage(SessionManager::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup({
            let control_state = control_state.clone();
            move |app| {
                match persistence::load_state(app.handle()) {
                    Ok(state) => {
                        if let Err(error) = control_state.replace_state(state) {
                            eprintln!("failed to initialize local control state: {error}");
                        }
                    }
                    Err(error) => {
                        eprintln!("failed to load persisted state during startup: {error}");
                    }
                }

                let router = control_api::router(control_state.clone());
                tauri::async_runtime::spawn(async move {
                    match tokio::net::TcpListener::bind("127.0.0.1:41731").await {
                        Ok(listener) => {
                            if let Err(error) = axum::serve(listener, router).await {
                                eprintln!("local control API stopped: {error}");
                            }
                        }
                        Err(error) => {
                            eprintln!("failed to bind local control API: {error}");
                        }
                    }
                });

                Ok(())
            }
        })
        .invoke_handler(tauri::generate_handler![
            spawn_pane_session,
            write_pane_input,
            close_pane_session,
            load_persisted_state,
            save_persisted_state
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) {
            if let Some(session_manager) = app_handle.try_state::<SessionManager>() {
                let _ = session_manager.shutdown_all();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use crate::models::PersistedAppState;
    use crate::persistence::{load_state_or_default_from_path, save_state_to_path};

    #[test]
    fn writes_and_reads_app_state_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");
        let state = PersistedAppState::default();

        save_state_to_path(&path, &state).unwrap();
        let restored = crate::persistence::load_state_from_path(&path).unwrap();

        assert_eq!(restored.workspaces.len(), 0);
    }

    #[test]
    fn loads_default_app_state_when_json_is_corrupt() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");

        std::fs::write(&path, "{ not valid json").unwrap();

        let restored = load_state_or_default_from_path(&path).unwrap();

        assert_eq!(restored, PersistedAppState::default());
    }
}
