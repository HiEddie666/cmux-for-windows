use std::{
    collections::HashMap,
    fmt,
    io::{self, Read, Write},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
};

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, PtySize};
use tauri::{AppHandle, Emitter};

use crate::models::{PaneSessionExitEvent, SessionEndReason, ShellType};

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
    ShuttingDown,
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(error) => write!(f, "session I/O error: {error}"),
            Self::Pty(error) => write!(f, "PTY error: {error}"),
            Self::SessionNotFound(pane_id) => write!(f, "no session found for pane `{pane_id}`"),
            Self::LockPoisoned => write!(f, "session state lock poisoned"),
            Self::ShuttingDown => write!(f, "session manager is shutting down"),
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
    killer: Box<dyn ChildKiller + Send + Sync>,
    writer: Box<dyn Write + Send>,
    exit_reason: Arc<Mutex<SessionEndReason>>,
}

enum SessionSlot {
    Pending {
        session_id: String,
        close_requested: bool,
    },
    Running(PaneSession),
}

impl SessionSlot {
    fn session_id(&self) -> &str {
        match self {
            Self::Pending { session_id, .. } => session_id,
            Self::Running(session) => &session.session_id,
        }
    }
}

#[derive(Default)]
struct SessionReservations {
    entries: HashMap<String, SessionSlot>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ReservationOutcome {
    New(String),
    Existing(String),
}

impl ReservationOutcome {
    fn session_id(&self) -> &str {
        match self {
            Self::New(session_id) | Self::Existing(session_id) => session_id,
        }
    }

    fn existing_session_id(&self) -> Option<&str> {
        match self {
            Self::Existing(session_id) => Some(session_id),
            Self::New(_) => None,
        }
    }
}

enum ActivationOutcome {
    Activated,
    CloseImmediately(PaneSession),
}

impl SessionReservations {
    fn reserve(&mut self, pane_id: &str) -> ReservationOutcome {
        if let Some(existing) = self.entries.get(pane_id) {
            return ReservationOutcome::Existing(existing.session_id().to_string());
        }

        let session_id = uuid::Uuid::new_v4().to_string();
        self.entries.insert(
            pane_id.to_string(),
            SessionSlot::Pending {
                session_id: session_id.clone(),
                close_requested: false,
            },
        );
        ReservationOutcome::New(session_id)
    }

    fn activate(
        &mut self,
        pane_id: &str,
        session_id: &str,
        session: PaneSession,
    ) -> ActivationOutcome {
        let Some(slot) = self.entries.remove(pane_id) else {
            return ActivationOutcome::CloseImmediately(session);
        };

        match slot {
            SessionSlot::Pending {
                session_id: pending_session_id,
                close_requested,
            } if pending_session_id == session_id => {
                if close_requested {
                    ActivationOutcome::CloseImmediately(session)
                } else {
                    self.entries
                        .insert(pane_id.to_string(), SessionSlot::Running(session));
                    ActivationOutcome::Activated
                }
            }
            other => {
                self.entries.insert(pane_id.to_string(), other);
                ActivationOutcome::CloseImmediately(session)
            }
        }
    }

    fn request_close(&mut self, pane_id: &str) -> Option<PaneSession> {
        match self.entries.remove(pane_id) {
            Some(SessionSlot::Running(session)) => Some(session),
            Some(SessionSlot::Pending { session_id, .. }) => {
                self.entries.insert(
                    pane_id.to_string(),
                    SessionSlot::Pending {
                        session_id,
                        close_requested: true,
                    },
                );
                None
            }
            None => None,
        }
    }

    fn get_running_mut(&mut self, pane_id: &str) -> Option<&mut PaneSession> {
        match self.entries.get_mut(pane_id) {
            Some(SessionSlot::Running(session)) => Some(session),
            _ => None,
        }
    }

    fn finalize_ended(&mut self, pane_id: &str, session_id: &str) {
        let should_remove = self
            .entries
            .get(pane_id)
            .is_some_and(|slot| slot.session_id() == session_id);

        if should_remove {
            self.entries.remove(pane_id);
        }
    }

    fn shutdown_all(&mut self) -> Vec<PaneSession> {
        let pane_ids: Vec<String> = self.entries.keys().cloned().collect();
        let mut running_sessions = Vec::new();

        for pane_id in pane_ids {
            if let Some(session) = self.request_close(&pane_id) {
                running_sessions.push(session);
            }
        }

        running_sessions
    }
}

#[derive(Default)]
pub struct SessionManager {
    sessions: Arc<Mutex<SessionReservations>>,
    shutting_down: AtomicBool,
}

impl SessionManager {
    pub fn spawn_session(
        &self,
        app: AppHandle,
        _workspace_id: String,
        pane_id: String,
        shell_type: ShellType,
    ) -> Result<SpawnedPaneSession, SessionError> {
        if self.shutting_down.load(Ordering::SeqCst) {
            return Err(SessionError::ShuttingDown);
        }

        let reservation = {
            let mut sessions = self
                .sessions
                .lock()
                .map_err(|_| SessionError::LockPoisoned)?;
            sessions.reserve(&pane_id)
        };

        if let Some(existing_session_id) = reservation.existing_session_id() {
            return Ok(SpawnedPaneSession {
                session_id: existing_session_id.to_string(),
            });
        }

        let session_id = reservation.session_id().to_string();
        let pty_system = native_pty_system();
        let pty_pair = pty_system.openpty(PtySize::default()).map_err(|error| {
            self.finish_failed_spawn(&pane_id, &session_id);
            SessionError::Pty(error.to_string())
        })?;

        let command = shell_command(shell_type);
        let mut child = pty_pair.slave.spawn_command(command).map_err(|error| {
            self.finish_failed_spawn(&pane_id, &session_id);
            SessionError::Pty(error.to_string())
        })?;
        let mut reader = pty_pair.master.try_clone_reader().map_err(|error| {
            self.finish_failed_spawn(&pane_id, &session_id);
            SessionError::Pty(error.to_string())
        })?;
        let writer = pty_pair.master.take_writer().map_err(|error| {
            self.finish_failed_spawn(&pane_id, &session_id);
            SessionError::Pty(error.to_string())
        })?;

        let output_event_name = format!("pane-output:{pane_id}");
        let exit_event_name = format!("pane-exit:{pane_id}");
        let exit_reason = Arc::new(Mutex::new(SessionEndReason::Exited));
        let exit_emitted = Arc::new(AtomicBool::new(false));

        {
            let sessions = Arc::clone(&self.sessions);
            let pane_id_for_reader = pane_id.clone();
            let session_id_for_reader = session_id.clone();
            let app_for_reader = app.clone();
            let exit_event_name_for_reader = exit_event_name.clone();
            let exit_reason_for_reader = Arc::clone(&exit_reason);
            let exit_emitted_for_reader = Arc::clone(&exit_emitted);
            thread::spawn(move || {
                let mut buffer = [0_u8; 4096];

                loop {
                    match reader.read(&mut buffer) {
                        Ok(0) => break,
                        Ok(read) => {
                            let output = String::from_utf8_lossy(&buffer[..read]).to_string();
                            let _ = app_for_reader.emit(&output_event_name, output);
                        }
                        Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    }
                }

                let kind = current_end_reason(&exit_reason_for_reader);
                emit_session_exit_once(
                    &app_for_reader,
                    &exit_event_name_for_reader,
                    &session_id_for_reader,
                    kind,
                    None,
                    Some(default_reason_for_end(kind)),
                    &exit_emitted_for_reader,
                );

                if let Ok(mut sessions) = sessions.lock() {
                    sessions.finalize_ended(&pane_id_for_reader, &session_id_for_reader);
                }
            });
        }

        let killer = child.clone_killer();

        {
            let sessions = Arc::clone(&self.sessions);
            let pane_id_for_waiter = pane_id.clone();
            let session_id_for_waiter = session_id.clone();
            let app_for_waiter = app;
            let exit_event_name_for_waiter = exit_event_name;
            let exit_reason_for_waiter = Arc::clone(&exit_reason);
            let exit_emitted_for_waiter = Arc::clone(&exit_emitted);
            thread::spawn(move || {
                let exit_status = child.wait().ok();
                let exit_code = exit_status.as_ref().map(|status| status.exit_code());
                let kind = current_end_reason(&exit_reason_for_waiter);
                let reason = exit_status
                    .as_ref()
                    .map(|status| format!("Process exited with code {}", status.exit_code()))
                    .or_else(|| Some(default_reason_for_end(kind)));

                emit_session_exit_once(
                    &app_for_waiter,
                    &exit_event_name_for_waiter,
                    &session_id_for_waiter,
                    kind,
                    exit_code,
                    reason,
                    &exit_emitted_for_waiter,
                );

                if let Ok(mut sessions) = sessions.lock() {
                    sessions.finalize_ended(&pane_id_for_waiter, &session_id_for_waiter);
                }
            });
        }

        let pane_session = PaneSession {
            session_id: session_id.clone(),
            killer,
            writer,
            exit_reason,
        };

        let activation = {
            let mut sessions = self
                .sessions
                .lock()
                .map_err(|_| SessionError::LockPoisoned)?;
            sessions.activate(&pane_id, &session_id, pane_session)
        };

        if let ActivationOutcome::CloseImmediately(session) = activation {
            close_running_session(session);
        }

        Ok(SpawnedPaneSession { session_id })
    }

    pub fn write_input(&self, pane_id: &str, data: &str) -> Result<(), SessionError> {
        let mut sessions = self
            .sessions
            .lock()
            .map_err(|_| SessionError::LockPoisoned)?;
        let session = sessions
            .get_running_mut(pane_id)
            .ok_or_else(|| SessionError::SessionNotFound(pane_id.to_string()))?;

        session.writer.write_all(data.as_bytes())?;
        session.writer.flush()?;
        Ok(())
    }

    pub fn close_session(&self, pane_id: &str) -> Result<(), SessionError> {
        let session = {
            let mut sessions = self
                .sessions
                .lock()
                .map_err(|_| SessionError::LockPoisoned)?;
            sessions.request_close(pane_id)
        };

        if let Some(session) = session {
            close_running_session(session);
        }

        Ok(())
    }

    pub fn shutdown_all(&self) -> Result<(), SessionError> {
        self.shutting_down.store(true, Ordering::SeqCst);

        let sessions = {
            let mut reservations = self
                .sessions
                .lock()
                .map_err(|_| SessionError::LockPoisoned)?;
            reservations.shutdown_all()
        };

        for session in sessions {
            close_running_session(session);
        }

        Ok(())
    }

    fn finish_failed_spawn(&self, pane_id: &str, session_id: &str) {
        if let Ok(mut sessions) = self.sessions.lock() {
            sessions.finalize_ended(pane_id, session_id);
        }
    }
}

impl Drop for SessionManager {
    fn drop(&mut self) {
        let _ = self.shutdown_all();
    }
}

#[cfg(target_os = "windows")]
fn shell_command(shell_type: ShellType) -> CommandBuilder {
    match shell_type {
        ShellType::Powershell => {
            let mut command = CommandBuilder::new("powershell.exe");
            command.arg("-NoLogo");
            command.arg("-NoProfile");
            command.arg("-NoExit");
            command.arg("-Command");
            command.arg("[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false)");
            command
        }
        ShellType::Cmd => {
            let mut command = CommandBuilder::new("cmd.exe");
            command.arg("/K");
            command.arg("chcp 65001>nul");
            command
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn shell_command(_shell_type: ShellType) -> CommandBuilder {
    CommandBuilder::new("/bin/sh")
}

fn close_running_session(mut session: PaneSession) {
    if let Ok(mut reason) = session.exit_reason.lock() {
        *reason = SessionEndReason::Closed;
    }

    let _ = session.killer.kill();
    let _ = session.writer.flush();
}

fn current_end_reason(exit_reason: &Arc<Mutex<SessionEndReason>>) -> SessionEndReason {
    exit_reason
        .lock()
        .map(|reason| *reason)
        .unwrap_or(SessionEndReason::Disconnected)
}

fn default_reason_for_end(kind: SessionEndReason) -> String {
    match kind {
        SessionEndReason::Closed => "Terminal session closed.".to_string(),
        SessionEndReason::Exited => "Terminal session exited.".to_string(),
        SessionEndReason::Failed => "Terminal session failed.".to_string(),
        SessionEndReason::Disconnected => "Terminal stream disconnected.".to_string(),
    }
}

fn emit_session_exit_once(
    app: &AppHandle,
    event_name: &str,
    session_id: &str,
    kind: SessionEndReason,
    exit_code: Option<u32>,
    reason: Option<String>,
    exit_emitted: &AtomicBool,
) {
    if exit_emitted.swap(true, Ordering::SeqCst) {
        return;
    }

    let _ = app.emit(
        event_name,
        PaneSessionExitEvent {
            kind,
            session_id: session_id.to_string(),
            reason,
            exit_code,
        },
    );
}

#[cfg(test)]
mod tests {
    use super::SessionReservations;

    #[test]
    fn reserve_returns_existing_session_id_for_same_pane_while_spawn_is_pending() {
        let mut reservations = SessionReservations::default();

        let first = reservations.reserve("pane-1");
        let second = reservations.reserve("pane-1");

        assert_eq!(second.existing_session_id(), Some(first.session_id()));
    }

    #[test]
    fn release_allows_new_session_for_same_pane() {
        let mut reservations = SessionReservations::default();

        let first = reservations.reserve("pane-1");
        reservations.finalize_ended("pane-1", first.session_id());
        let second = reservations.reserve("pane-1");

        assert_ne!(first.session_id(), second.session_id());
    }
}
