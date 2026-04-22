use std::{
    ffi::OsString,
    fmt, fs,
    io::{self, Write},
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
    let temp_path = temp_state_path(path);
    let backup_path = backup_state_path(path);

    match load_state_from_path(path) {
        Ok(state) => Ok(state),
        Err(PersistenceError::Io(error)) if error.kind() == io::ErrorKind::NotFound => {
            recover_or_default(path, [temp_path.clone(), backup_path.clone()])
        }
        Err(PersistenceError::Json(_)) => {
            quarantine_corrupt_file(path)?;
            recover_or_default(path, [temp_path, backup_path])
        }
        Err(error) => Err(error),
    }
}

pub fn save_state_to_path(path: &Path, state: &PersistedAppState) -> Result<(), PersistenceError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let bytes = serde_json::to_vec_pretty(state)?;
    let temp_path = temp_state_path(path);
    let backup_path = backup_state_path(path);
    let mut temp_file = fs::File::create(&temp_path)?;
    temp_file.write_all(&bytes)?;
    temp_file.sync_all()?;

    if path.exists() {
        if backup_path.exists() {
            fs::remove_file(&backup_path)?;
        }

        fs::rename(path, &backup_path)?;
    }

    fs::rename(&temp_path, path)?;
    fs::File::open(path)?.sync_all()?;
    sync_parent_dir(path)?;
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

fn recover_or_default<const N: usize>(
    primary_path: &Path,
    recovery_candidates: [PathBuf; N],
) -> Result<PersistedAppState, PersistenceError> {
    for candidate in recovery_candidates {
        match load_state_from_path(&candidate) {
            Ok(state) => {
                if candidate != primary_path {
                    save_state_to_path(primary_path, &state)?;
                }
                return Ok(state);
            }
            Err(PersistenceError::Io(error)) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(PersistenceError::Json(_)) => quarantine_corrupt_file(&candidate)?,
            Err(error) => return Err(error),
        }
    }

    Ok(PersistedAppState::default())
}

fn temp_state_path(path: &Path) -> PathBuf {
    append_path_suffix(path, ".tmp")
}

fn backup_state_path(path: &Path) -> PathBuf {
    append_path_suffix(path, ".bak")
}

fn corrupt_state_path(path: &Path) -> PathBuf {
    append_path_suffix(path, ".corrupt")
}

fn append_path_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut file_name = path.file_name().map_or_else(OsString::new, OsString::from);
    file_name.push(suffix);
    path.with_file_name(file_name)
}

fn quarantine_corrupt_file(path: &Path) -> Result<(), PersistenceError> {
    if !path.exists() {
        return Ok(());
    }

    let corrupt_path = corrupt_state_path(path);
    if corrupt_path.exists() {
        fs::remove_file(&corrupt_path)?;
    }

    fs::rename(path, corrupt_path)?;
    Ok(())
}

#[cfg(unix)]
fn sync_parent_dir(path: &Path) -> Result<(), PersistenceError> {
    let Some(parent) = path.parent() else {
        return Ok(());
    };

    fs::File::open(parent)?.sync_all()?;
    Ok(())
}

#[cfg(not(unix))]
fn sync_parent_dir(_path: &Path) -> Result<(), PersistenceError> {
    Ok(())
}
