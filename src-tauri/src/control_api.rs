use std::{
    net::TcpListener,
    sync::{Arc, RwLock, RwLockReadGuard, RwLockWriteGuard},
};

use axum::{
    extract::rejection::JsonRejection,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::{
    models::{PaneStatus, PersistedAppState},
    observers, persistence,
};

pub const CONTROL_STATE_UPDATED_EVENT: &str = "control-state-updated";
pub const WORKSPACE_SIDEBAR_SNAPSHOT_EVENT: &str = "workspace-sidebar-snapshot";
pub const PANE_STATUS_UPDATED_EVENT: &str = "pane-status-updated";
pub const CONTROL_API_ADDRESS: &str = "127.0.0.1:41731";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ControlApiStatus {
    Available,
    Degraded,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ControlApiRuntimeState {
    pub status: ControlApiStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub address: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

impl ControlApiRuntimeState {
    pub fn available(address: impl Into<String>) -> Self {
        Self {
            status: ControlApiStatus::Available,
            address: Some(address.into()),
            message: None,
        }
    }

    pub fn degraded(message: impl Into<String>) -> Self {
        Self {
            status: ControlApiStatus::Degraded,
            address: Some(CONTROL_API_ADDRESS.to_string()),
            message: Some(message.into()),
        }
    }
}

impl Default for ControlApiRuntimeState {
    fn default() -> Self {
        Self {
            status: ControlApiStatus::Degraded,
            address: None,
            message: Some("local control API has not started".to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlStateSyncPayload {
    pub revision: u64,
    pub control_api: ControlApiRuntimeState,
    pub workspaces: Vec<crate::models::PersistedWorkspace>,
    #[serde(default)]
    pub active_workspace_id: Option<String>,
    pub next_workspace_number: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlStateSyncResult {
    pub applied: bool,
    pub state: ControlStateSyncPayload,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PaneStatusKind {
    Idle,
    Running,
    NeedsInput,
}

impl From<PaneStatusKind> for PaneStatus {
    fn from(value: PaneStatusKind) -> Self {
        match value {
            PaneStatusKind::Idle => Self::Idle,
            PaneStatusKind::Running => Self::Running,
            PaneStatusKind::NeedsInput => Self::NeedsInput,
        }
    }
}

impl From<PaneStatus> for PaneStatusKind {
    fn from(value: PaneStatus) -> Self {
        match value {
            PaneStatus::Idle => Self::Idle,
            PaneStatus::Running => Self::Running,
            PaneStatus::NeedsInput => Self::NeedsInput,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct PaneStatusPayload {
    pub status: PaneStatusKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StateSummary {
    pub active_workspace_id: Option<String>,
    pub workspace_count: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaneStatusResponse {
    pub pane_id: String,
    pub workspace_id: String,
    pub status: PaneStatusKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaneFocusResponse {
    pub pane_id: String,
    pub workspace_id: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSidebarSnapshotEvent {
    pub workspace_id: String,
    pub snapshot: crate::models::PersistedSidebarSnapshot,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaneStatusUpdatedEvent {
    pub workspace_id: String,
    pub pane_id: String,
    pub status: PaneStatusKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFocusResponse {
    pub workspace_id: String,
}

#[derive(Debug, Clone, Serialize)]
struct ErrorResponse {
    error: String,
}

#[derive(Debug)]
pub enum ControlApiError {
    BadRequest(String),
    NotFound(String),
    Internal(String),
}

impl std::fmt::Display for ControlApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::BadRequest(message) | Self::NotFound(message) | Self::Internal(message) => {
                f.write_str(message)
            }
        }
    }
}

impl std::error::Error for ControlApiError {}

impl IntoResponse for ControlApiError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::BadRequest(_) => StatusCode::BAD_REQUEST,
            Self::NotFound(_) => StatusCode::NOT_FOUND,
            Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let body = Json(ErrorResponse {
            error: self.to_string(),
        });

        (status, body).into_response()
    }
}

#[derive(Debug, Clone)]
struct LocalControlRuntimeState {
    persisted: PersistedAppState,
    revision: u64,
    control_api: ControlApiRuntimeState,
}

impl Default for LocalControlRuntimeState {
    fn default() -> Self {
        Self {
            persisted: PersistedAppState::default(),
            revision: 0,
            control_api: ControlApiRuntimeState::default(),
        }
    }
}

#[derive(Clone, Default)]
pub struct LocalControlState {
    inner: Arc<RwLock<LocalControlRuntimeState>>,
}

impl LocalControlState {
    #[cfg(test)]
    pub fn current_state(&self) -> Result<PersistedAppState, ControlApiError> {
        Ok(self.read_state()?.persisted.clone())
    }

    pub fn persisted_state(&self) -> Result<PersistedAppState, ControlApiError> {
        Ok(self.read_state()?.persisted.clone())
    }

    pub fn replace_state(
        &self,
        mut state: PersistedAppState,
    ) -> Result<PersistedAppState, ControlApiError> {
        observers::refresh_sidebar_snapshots(&mut state);
        let mut guard = self.write_state()?;
        guard.persisted = state.clone();
        guard.revision += 1;
        Ok(state)
    }

    #[cfg(test)]
    pub fn sync_live_state(
        &self,
        payload: ControlStateSyncPayload,
    ) -> Result<ControlStateSyncResult, ControlApiError> {
        self.sync_live_state_with(payload, |_| Ok(()))
    }

    pub fn sync_live_state_with_persistence<R: tauri::Runtime>(
        &self,
        app: &AppHandle<R>,
        payload: ControlStateSyncPayload,
    ) -> Result<ControlStateSyncResult, ControlApiError> {
        self.sync_live_state_with(payload, |persisted| {
            persistence::save_state(app, persisted).map_err(|error| {
                ControlApiError::Internal(format!(
                    "failed to persist control-state update: {error}"
                ))
            })
        })
    }

    fn sync_live_state_with(
        &self,
        payload: ControlStateSyncPayload,
        persist: impl FnOnce(&PersistedAppState) -> Result<(), ControlApiError>,
    ) -> Result<ControlStateSyncResult, ControlApiError> {
        let mut guard = self.write_state()?;
        if payload.revision != guard.revision {
            return Ok(ControlStateSyncResult {
                applied: false,
                state: sync_payload_from_state(&guard),
            });
        }

        let sidebar = guard.persisted.sidebar.clone();
        let mut persisted = PersistedAppState {
            workspaces: payload.workspaces,
            active_workspace_id: payload.active_workspace_id,
            next_workspace_number: payload.next_workspace_number,
            sidebar,
        };
        observers::refresh_sidebar_snapshots(&mut persisted);
        persist(&persisted)?;
        guard.persisted = persisted;
        guard.revision += 1;

        Ok(ControlStateSyncResult {
            applied: true,
            state: sync_payload_from_state(&guard),
        })
    }

    pub fn sync_live_payload(&self) -> Result<ControlStateSyncPayload, ControlApiError> {
        let state = self.read_state()?;
        Ok(sync_payload_from_state(&state))
    }

    pub fn summary(&self) -> Result<StateSummary, ControlApiError> {
        let state = self.read_state()?;
        Ok(StateSummary {
            active_workspace_id: state.persisted.active_workspace_id.clone(),
            workspace_count: state.persisted.workspaces.len(),
        })
    }

    pub fn focus_workspace(
        &self,
        workspace_id: &str,
    ) -> Result<WorkspaceFocusResponse, ControlApiError> {
        let mut state = self.write_state()?;
        let workspace_id = state
            .persisted
            .workspaces
            .iter()
            .find(|workspace| workspace.id == workspace_id)
            .map(|workspace| workspace.id.clone())
            .ok_or_else(|| {
                ControlApiError::NotFound(format!("workspace `{workspace_id}` not found"))
            })?;

        state.persisted.active_workspace_id = Some(workspace_id.clone());
        state.revision += 1;
        Ok(WorkspaceFocusResponse { workspace_id })
    }

    pub fn focus_pane(&self, pane_id: &str) -> Result<PaneFocusResponse, ControlApiError> {
        let mut state = self.write_state()?;
        let workspace_index = find_workspace_index_for_pane(&state.persisted, pane_id)?;
        let workspace_id = {
            let workspace = &mut state.persisted.workspaces[workspace_index];
            workspace.active_pane_id = pane_id.to_string();
            workspace.id.clone()
        };
        state.persisted.active_workspace_id = Some(workspace_id.clone());
        state.revision += 1;

        Ok(PaneFocusResponse {
            pane_id: pane_id.to_string(),
            workspace_id,
        })
    }

    pub fn set_pane_status(
        &self,
        pane_id: &str,
        payload: PaneStatusPayload,
    ) -> Result<PaneStatusResponse, ControlApiError> {
        let mut state = self.write_state()?;
        let workspace_index = find_workspace_index_for_pane(&state.persisted, pane_id)?;
        let workspace_id = {
            let workspace = &mut state.persisted.workspaces[workspace_index];
            let pane = workspace
                .panes
                .get_mut(pane_id)
                .ok_or_else(|| ControlApiError::NotFound(format!("pane `{pane_id}` not found")))?;

            pane.status = payload.status.into();
            pane.status_reason = payload.reason.clone();
            observers::refresh_workspace_snapshot(workspace);
            workspace.id.clone()
        };
        state.revision += 1;

        Ok(PaneStatusResponse {
            pane_id: pane_id.to_string(),
            workspace_id,
            status: payload.status,
            reason: payload.reason,
        })
    }

    pub fn set_control_api_state(
        &self,
        next_state: ControlApiRuntimeState,
    ) -> Result<ControlStateSyncPayload, ControlApiError> {
        let mut state = self.write_state()?;
        if state.control_api != next_state {
            state.control_api = next_state;
            state.revision += 1;
        }

        Ok(sync_payload_from_state(&state))
    }

    fn read_state(&self) -> Result<RwLockReadGuard<'_, LocalControlRuntimeState>, ControlApiError> {
        self.inner
            .read()
            .map_err(|_| ControlApiError::Internal("control state lock poisoned".to_string()))
    }

    fn write_state(
        &self,
    ) -> Result<RwLockWriteGuard<'_, LocalControlRuntimeState>, ControlApiError> {
        self.inner
            .write()
            .map_err(|_| ControlApiError::Internal("control state lock poisoned".to_string()))
    }
}

fn sync_payload_from_state(state: &LocalControlRuntimeState) -> ControlStateSyncPayload {
    ControlStateSyncPayload {
        revision: state.revision,
        control_api: state.control_api.clone(),
        workspaces: state.persisted.workspaces.clone(),
        active_workspace_id: state.persisted.active_workspace_id.clone(),
        next_workspace_number: state.persisted.next_workspace_number,
    }
}

#[derive(Clone)]
pub struct ControlApiRouterState {
    pub app_handle: Option<AppHandle>,
    pub control_state: LocalControlState,
}

impl From<JsonRejection> for ControlApiError {
    fn from(value: JsonRejection) -> Self {
        Self::BadRequest(format!("invalid JSON payload: {value}"))
    }
}

fn find_workspace_index_for_pane(
    state: &PersistedAppState,
    pane_id: &str,
) -> Result<usize, ControlApiError> {
    state
        .workspaces
        .iter()
        .position(|workspace| workspace.panes.contains_key(pane_id))
        .ok_or_else(|| ControlApiError::NotFound(format!("pane `{pane_id}` not found")))
}

pub fn router(app_handle: AppHandle, control_state: LocalControlState) -> Router {
    Router::new()
        .route("/api/panes/:pane_id/status", post(set_pane_status))
        .route("/api/panes/:pane_id/focus", post(focus_pane))
        .route("/api/workspaces/:workspace_id/focus", post(focus_workspace))
        .route("/api/state/summary", get(state_summary))
        .with_state(ControlApiRouterState {
            app_handle: Some(app_handle),
            control_state,
        })
}

pub fn bind_local_control_api_listener(
    control_state: &LocalControlState,
    bind: impl FnOnce(&str) -> std::io::Result<TcpListener>,
) -> Result<Option<TcpListener>, ControlApiError> {
    match bind(CONTROL_API_ADDRESS) {
        Ok(listener) => {
            let _ = control_state
                .set_control_api_state(ControlApiRuntimeState::available(CONTROL_API_ADDRESS))?;
            Ok(Some(listener))
        }
        Err(error) => {
            let message =
                format!("failed to bind local control API on {CONTROL_API_ADDRESS}: {error}");
            eprintln!("{message}");
            let _ =
                control_state.set_control_api_state(ControlApiRuntimeState::degraded(message))?;
            Ok(None)
        }
    }
}

async fn set_pane_status(
    State(state): State<ControlApiRouterState>,
    Path(pane_id): Path<String>,
    payload: Result<Json<PaneStatusPayload>, JsonRejection>,
) -> Result<Json<PaneStatusResponse>, ControlApiError> {
    let Json(payload) = payload.map_err(ControlApiError::from)?;
    let response = state.control_state.set_pane_status(&pane_id, payload)?;
    emit_control_state_update(&state)?;
    Ok(Json(response))
}

async fn focus_pane(
    State(state): State<ControlApiRouterState>,
    Path(pane_id): Path<String>,
) -> Result<Json<PaneFocusResponse>, ControlApiError> {
    let response = state.control_state.focus_pane(&pane_id)?;
    emit_control_state_update(&state)?;
    Ok(Json(response))
}

async fn focus_workspace(
    State(state): State<ControlApiRouterState>,
    Path(workspace_id): Path<String>,
) -> Result<Json<WorkspaceFocusResponse>, ControlApiError> {
    let response = state.control_state.focus_workspace(&workspace_id)?;
    emit_control_state_update(&state)?;
    Ok(Json(response))
}

async fn state_summary(
    State(state): State<ControlApiRouterState>,
) -> Result<Json<StateSummary>, ControlApiError> {
    Ok(Json(state.control_state.summary()?))
}

pub fn emit_control_state_update_for(
    app_handle: &AppHandle,
    control_state: &LocalControlState,
) -> Result<(), ControlApiError> {
    let payload = control_state.sync_live_payload()?;
    app_handle
        .emit(CONTROL_STATE_UPDATED_EVENT, payload.clone())
        .map_err(|error| {
            ControlApiError::Internal(format!("failed to emit control-state update: {error}"))
        })?;

    for workspace in &payload.workspaces {
        app_handle
            .emit(
                WORKSPACE_SIDEBAR_SNAPSHOT_EVENT,
                WorkspaceSidebarSnapshotEvent {
                    workspace_id: workspace.id.clone(),
                    snapshot: workspace.sidebar_snapshot.clone(),
                },
            )
            .map_err(|error| {
                ControlApiError::Internal(format!(
                    "failed to emit workspace sidebar snapshot: {error}"
                ))
            })?;

        for pane in workspace.panes.values() {
            app_handle
                .emit(
                    PANE_STATUS_UPDATED_EVENT,
                    PaneStatusUpdatedEvent {
                        workspace_id: workspace.id.clone(),
                        pane_id: pane.id.clone(),
                        status: PaneStatusKind::from(pane.status),
                        reason: pane.status_reason.clone(),
                    },
                )
                .map_err(|error| {
                    ControlApiError::Internal(format!("failed to emit pane status update: {error}"))
                })?;
        }
    }

    Ok(())
}

fn emit_control_state_update(state: &ControlApiRouterState) -> Result<(), ControlApiError> {
    if let Some(app_handle) = &state.app_handle {
        persistence::save_state(app_handle, &state.control_state.persisted_state()?).map_err(
            |error| {
                ControlApiError::Internal(format!(
                    "failed to persist control-state update: {error}"
                ))
            },
        )?;
        emit_control_state_update_for(app_handle, &state.control_state)?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use axum::{
        body::Body,
        http::{Request, StatusCode},
    };
    use tower::ServiceExt;

    use super::{ControlStateSyncPayload, LocalControlState, PaneStatusKind, PaneStatusPayload};
    use crate::models::{
        PaneStatus, PersistedAppState, PersistedLayoutNode, PersistedPaneRecord,
        PersistedSidebarSnapshot, PersistedSidebarState, PersistedWorkspace, ShellType,
    };

    #[test]
    fn rejects_unknown_status_values() {
        let payload = serde_json::from_str::<PaneStatusPayload>(r#"{"status":"broken"}"#);
        assert!(payload.is_err());
    }

    #[test]
    fn updates_pane_status_and_session_summary() {
        let state = LocalControlState::default();
        let app_state = sample_app_state();
        state.replace_state(app_state).unwrap();

        let response = state
            .set_pane_status(
                "pane-1",
                PaneStatusPayload {
                    status: PaneStatusKind::NeedsInput,
                    reason: Some("check output".to_string()),
                },
            )
            .unwrap();

        assert_eq!(response.status, PaneStatusKind::NeedsInput);

        let snapshot = state.current_state().unwrap();
        let workspace = &snapshot.workspaces[0];
        let pane = workspace.panes.get("pane-1").unwrap();
        let summary = &workspace.sidebar_snapshot.session_summaries[0];

        assert_eq!(pane.status, PaneStatus::NeedsInput);
        assert_eq!(summary.status, PaneStatus::NeedsInput);
        assert_eq!(summary.reason.as_deref(), Some("check output"));
    }

    #[test]
    fn syncs_live_state_for_new_workspace_and_pane() {
        let state = LocalControlState::default();

        state
            .sync_live_state(ControlStateSyncPayload {
                revision: 0,
                control_api: super::ControlApiRuntimeState::available(super::CONTROL_API_ADDRESS),
                workspaces: sample_app_state().workspaces,
                active_workspace_id: Some("workspace-1".to_string()),
                next_workspace_number: 2,
            })
            .unwrap();

        let response = state.focus_pane("pane-1").unwrap();

        assert_eq!(response.workspace_id, "workspace-1");
    }

    #[test]
    fn rejects_stale_live_state_snapshots_after_api_mutation() {
        let state = LocalControlState::default();
        state.replace_state(sample_app_state()).unwrap();

        let stale_snapshot = state.sync_live_payload().unwrap();
        state
            .set_pane_status(
                "pane-1",
                PaneStatusPayload {
                    status: PaneStatusKind::NeedsInput,
                    reason: Some("backend changed first".to_string()),
                },
            )
            .unwrap();

        let authoritative = state
            .sync_live_state(ControlStateSyncPayload {
                workspaces: sample_app_state().workspaces,
                ..stale_snapshot
            })
            .unwrap();

        assert!(!authoritative.applied);
        assert!(authoritative.state.revision > stale_snapshot.revision);
        assert_eq!(
            state.current_state().unwrap().workspaces[0].panes["pane-1"].status,
            PaneStatus::NeedsInput
        );
    }

    #[test]
    fn does_not_accept_frontend_sync_when_persistence_fails() {
        let state = LocalControlState::default();
        state.replace_state(sample_app_state()).unwrap();
        let before = state.sync_live_payload().unwrap();

        let result = state.sync_live_state_with(
            ControlStateSyncPayload {
                revision: before.revision,
                control_api: before.control_api.clone(),
                workspaces: vec![PersistedWorkspace {
                    panes: {
                        let mut panes = BTreeMap::new();
                        panes.insert(
                            "pane-1".to_string(),
                            PersistedPaneRecord {
                                id: "pane-1".to_string(),
                                workspace_id: "workspace-1".to_string(),
                                shell_type: ShellType::Powershell,
                                title: "Pane 1".to_string(),
                                status: PaneStatus::Running,
                                status_reason: Some("frontend edit".to_string()),
                                session_id: Some("session-1".to_string()),
                                cwd: Some(".".to_string()),
                                created_at: "2026-04-20T00:00:00.000Z".to_string(),
                            },
                        );
                        panes
                    },
                    sidebar_snapshot: PersistedSidebarSnapshot::default(),
                    updated_at: "2026-04-20T00:00:01.000Z".to_string(),
                    ..sample_app_state().workspaces[0].clone()
                }],
                active_workspace_id: Some("workspace-1".to_string()),
                next_workspace_number: 2,
            },
            |_| Err(super::ControlApiError::Internal("disk full".to_string())),
        );

        assert!(result.is_err());

        let after = state.sync_live_payload().unwrap();
        assert_eq!(after.revision, before.revision);
        assert_eq!(
            state.current_state().unwrap().workspaces[0].panes["pane-1"].status,
            PaneStatus::Idle
        );
    }

    #[test]
    fn marks_control_api_as_degraded_when_bind_fails() {
        let state = LocalControlState::default();

        let listener = super::bind_local_control_api_listener(&state, |_| {
            Err(std::io::Error::new(
                std::io::ErrorKind::AddrInUse,
                "port already in use",
            ))
        })
        .unwrap();

        assert!(listener.is_none());

        let payload = state.sync_live_payload().unwrap();
        assert_eq!(
            payload.control_api.status,
            super::ControlApiStatus::Degraded
        );
        assert!(payload
            .control_api
            .message
            .as_deref()
            .unwrap_or_default()
            .contains("port already in use"));
    }

    #[tokio::test]
    async fn rejects_invalid_status_payload_with_bad_request() {
        let state = LocalControlState::default();
        state.replace_state(sample_app_state()).unwrap();
        let app = axum::Router::new()
            .route(
                "/api/panes/:pane_id/status",
                axum::routing::post(super::set_pane_status),
            )
            .with_state(super::ControlApiRouterState {
                app_handle: None,
                control_state: state,
            });

        let response = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/panes/pane-1/status")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"status":"broken"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    fn sample_app_state() -> PersistedAppState {
        let pane = PersistedPaneRecord {
            id: "pane-1".to_string(),
            workspace_id: "workspace-1".to_string(),
            shell_type: ShellType::Powershell,
            title: "Pane 1".to_string(),
            status: PaneStatus::Idle,
            status_reason: None,
            session_id: Some("session-1".to_string()),
            cwd: Some(".".to_string()),
            created_at: "2026-04-20T00:00:00.000Z".to_string(),
        };
        let mut panes = BTreeMap::new();
        panes.insert(pane.id.clone(), pane);

        PersistedAppState {
            workspaces: vec![PersistedWorkspace {
                id: "workspace-1".to_string(),
                name: "Workspace 1".to_string(),
                root_path: ".".to_string(),
                layout_tree: PersistedLayoutNode::Pane {
                    pane_id: "pane-1".to_string(),
                },
                panes,
                active_pane_id: "pane-1".to_string(),
                sidebar_snapshot: PersistedSidebarSnapshot::default(),
                created_at: "2026-04-20T00:00:00.000Z".to_string(),
                updated_at: "2026-04-20T00:00:00.000Z".to_string(),
            }],
            active_workspace_id: Some("workspace-1".to_string()),
            next_workspace_number: 2,
            sidebar: PersistedSidebarState::default(),
        }
    }
}
