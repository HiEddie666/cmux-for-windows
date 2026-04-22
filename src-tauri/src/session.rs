use std::{
    collections::HashMap,
    fmt,
    io::{self, Read, Write},
    sync::{Arc, Mutex},
    thread,
};

use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::models::ShellType;

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnedPaneSession {
    pub session_id: String,
}

#[derive(Debug)]
pub enum SessionError {
    Io(io::Error),
    Pty(String),
    SessionNotFound(String),
    LockPoisoned,
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(error) => write!(f, "session I/O error: {error}"),
            Self::Pty(error) => write!(f, "PTY error: {error}"),
            Self::SessionNotFound(pane_id) => write!(f, "no session found for pane `{pane_id}`"),
            Self::LockPoisoned => write!(f, "session state lock poisoned"),
        }
    }
}

impl std::error::Error for SessionError {}

impl From<io::Error> for SessionError {
    fn from(value: io::Error) -> Self {
        Self::Io(value)
    }
}

struct PaneSession {
    session_id: String,
    _workspace_id: String,
    _shell_type: ShellType,
    _child: Box<dyn portable_pty::Child + Send + Sync>,
    writer: Box<dyn Write + Send>,
}

#[derive(Default)]
pub struct SessionManager {
    sessions: Arc<Mutex<HashMap<String, PaneSession>>>,
}

impl SessionManager {
    pub fn spawn_session(
        &self,
        app: AppHandle,
        workspace_id: String,
        pane_id: String,
        shell_type: ShellType,
    ) -> Result<SpawnedPaneSession, SessionError> {
        {
            let sessions = self
                .sessions
                .lock()
                .map_err(|_| SessionError::LockPoisoned)?;
            if let Some(existing) = sessions.get(&pane_id) {
                return Ok(SpawnedPaneSession {
                    session_id: existing.session_id.clone(),
                });
            }
        }

        let pty_system = native_pty_system();
        let pty_pair = pty_system
            .openpty(PtySize::default())
            .map_err(|error| SessionError::Pty(error.to_string()))?;

        let command = shell_command(shell_type);
        let child = pty_pair
            .slave
            .spawn_command(command)
            .map_err(|error| SessionError::Pty(error.to_string()))?;
        let mut reader = pty_pair
            .master
            .try_clone_reader()
            .map_err(|error| SessionError::Pty(error.to_string()))?;
        let writer = pty_pair
            .master
            .take_writer()
            .map_err(|error| SessionError::Pty(error.to_string()))?;
        let session_id = Uuid::new_v4().to_string();
        let event_name = format!("pane-output:{pane_id}");
        let sessions = Arc::clone(&self.sessions);
        let pane_id_for_thread = pane_id.clone();

        thread::spawn(move || {
            let mut buffer = [0_u8; 4096];

            loop {
                match reader.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(read) => {
                        let output = String::from_utf8_lossy(&buffer[..read]).to_string();
                        let _ = app.emit(&event_name, output);
                    }
                    Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }

            if let Ok(mut sessions) = sessions.lock() {
                sessions.remove(&pane_id_for_thread);
            }
        });

        let pane_session = PaneSession {
            session_id: session_id.clone(),
            _workspace_id: workspace_id,
            _shell_type: shell_type,
            _child: child,
            writer,
        };

        let mut sessions = self
            .sessions
            .lock()
            .map_err(|_| SessionError::LockPoisoned)?;
        if let Some(existing) = sessions.get(&pane_id) {
            return Ok(SpawnedPaneSession {
                session_id: existing.session_id.clone(),
            });
        }

        sessions.insert(pane_id, pane_session);

        Ok(SpawnedPaneSession { session_id })
    }

    pub fn write_input(&self, pane_id: &str, data: &str) -> Result<(), SessionError> {
        let mut sessions = self
            .sessions
            .lock()
            .map_err(|_| SessionError::LockPoisoned)?;
        let session = sessions
            .get_mut(pane_id)
            .ok_or_else(|| SessionError::SessionNotFound(pane_id.to_string()))?;

        session.writer.write_all(data.as_bytes())?;
        session.writer.flush()?;
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn shell_command(shell_type: ShellType) -> CommandBuilder {
    let mut command = match shell_type {
        ShellType::Powershell => CommandBuilder::new("powershell.exe"),
        ShellType::Cmd => CommandBuilder::new("cmd.exe"),
    };

    if matches!(shell_type, ShellType::Powershell) {
        command.arg("-NoLogo");
    }

    command
}

#[cfg(not(target_os = "windows"))]
fn shell_command(_shell_type: ShellType) -> CommandBuilder {
    CommandBuilder::new("/bin/sh")
}
