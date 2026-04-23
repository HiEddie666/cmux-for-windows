mod commands;
mod control_api;
mod models;
mod observers;
mod persistence;
mod session;

use commands::{
    close_pane_session, load_persisted_state, save_persisted_state, spawn_pane_session,
    sync_control_state, write_pane_input,
};
use control_api::LocalControlState;
use session::SessionManager;
use tauri::Manager;

async fn serve_local_control_api(
    std_listener: std::net::TcpListener,
    router: axum::Router,
) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::from_std(std_listener)?;
    axum::serve(listener, router).await
}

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
            move |app| -> Result<(), Box<dyn std::error::Error>> {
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

                if let Some(std_listener) =
                    control_api::bind_local_control_api_listener(&control_state, |address| {
                        std::net::TcpListener::bind(address)
                    })?
                {
                    std_listener.set_nonblocking(true)?;
                    let router = control_api::router(app.handle().clone(), control_state.clone());
                    let app_handle = app.handle().clone();
                    let control_state = control_state.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(error) = serve_local_control_api(std_listener, router).await {
                            let message = format!("local control API stopped: {error}");
                            eprintln!("{message}");
                            if let Err(status_error) = control_state
                                .set_control_api_state(control_api::ControlApiRuntimeState::degraded(message))
                                .and_then(|_| {
                                    control_api::emit_control_state_update_for(
                                        &app_handle,
                                        &control_state,
                                    )
                                })
                            {
                                eprintln!("failed to broadcast local control API degradation: {status_error}");
                            }
                        }
                    });
                } else {
                    eprintln!("continuing without the local control API because loopback bind failed");
                }

                if let Err(error) =
                    control_api::emit_control_state_update_for(&app.handle().clone(), &control_state)
                {
                    eprintln!("failed to emit initial control-state snapshot: {error}");
                }

                Ok(())
            }
        })
        .invoke_handler(tauri::generate_handler![
            spawn_pane_session,
            write_pane_input,
            close_pane_session,
            load_persisted_state,
            save_persisted_state,
            sync_control_state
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
    use axum::Router;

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

    #[test]
    fn creates_local_control_api_future_without_tokio_runtime() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();

        let result =
            std::panic::catch_unwind(|| super::serve_local_control_api(listener, Router::new()));

        assert!(result.is_ok());
    }
}
