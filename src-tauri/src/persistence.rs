use std::{
    fmt, fs, io,
    path::{Path, PathBuf},
};

use tauri::{AppHandle, Manager, Runtime};

use crate::models::PersistedAppState;

const STATE_FILE_NAME: &str = "state.json";

#[derive(Debug)]
pub enum PersistenceError {
    Io(io::Error),
    Json(serde_json::Error),
    AppDataPath(String),
}

impl fmt::Display for PersistenceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(error) => write!(f, "persistence I/O error: {error}"),
            Self::Json(error) => write!(f, "persistence JSON error: {error}"),
            Self::AppDataPath(error) => write!(f, "failed to resolve app data path: {error}"),
        }
    }
}

impl std::error::Error for PersistenceError {}

impl From<io::Error> for PersistenceError {
    fn from(value: io::Error) -> Self {
        Self::Io(value)
    }
}

impl From<serde_json::Error> for PersistenceError {
    fn from(value: serde_json::Error) -> Self {
        Self::Json(value)
    }
}

pub fn load_state_from_path(path: &Path) -> Result<PersistedAppState, PersistenceError> {
    let contents = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&contents)?)
}

pub fn load_state_or_default_from_path(path: &Path) -> Result<PersistedAppState, PersistenceError> {
    match load_state_from_path(path) {
        Ok(state) => Ok(state),
        Err(PersistenceError::Io(error)) if error.kind() == io::ErrorKind::NotFound => {
            Ok(PersistedAppState::default())
        }
        Err(error) => Err(error),
    }
}

pub fn save_state_to_path(path: &Path, state: &PersistedAppState) -> Result<(), PersistenceError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let bytes = serde_json::to_vec_pretty(state)?;
    let temp_path = path.with_extension("tmp");
    fs::write(&temp_path, bytes)?;

    if path.exists() {
        fs::remove_file(path)?;
    }

    fs::rename(temp_path, path)?;
    Ok(())
}

pub fn app_state_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, PersistenceError> {
    app.path()
        .app_data_dir()
        .map(|path| path.join(STATE_FILE_NAME))
        .map_err(|error| PersistenceError::AppDataPath(error.to_string()))
}

pub fn load_state<R: Runtime>(app: &AppHandle<R>) -> Result<PersistedAppState, PersistenceError> {
    let path = app_state_path(app)?;
    load_state_or_default_from_path(&path)
}

pub fn save_state<R: Runtime>(
    app: &AppHandle<R>,
    state: &PersistedAppState,
) -> Result<(), PersistenceError> {
    let path = app_state_path(app)?;
    save_state_to_path(&path, state)
}
