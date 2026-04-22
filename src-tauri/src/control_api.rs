use std::sync::{Arc, RwLock, RwLockReadGuard, RwLockWriteGuard};

use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};

use crate::{
    models::{PaneStatus, PersistedAppState},
    observers,
};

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
pub struct WorkspaceFocusResponse {
    pub workspace_id: String,
}

#[derive(Debug, Clone, Serialize)]
struct ErrorResponse {
    error: String,
}

#[derive(Debug)]
pub enum ControlApiError {
    NotFound(String),
    Internal(String),
}

impl std::fmt::Display for ControlApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound(message) | Self::Internal(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for ControlApiError {}

impl IntoResponse for ControlApiError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::NotFound(_) => StatusCode::NOT_FOUND,
            Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let body = Json(ErrorResponse {
            error: self.to_string(),
        });

        (status, body).into_response()
    }
}

#[derive(Clone, Default)]
pub struct LocalControlState {
    inner: Arc<RwLock<PersistedAppState>>,
}

impl LocalControlState {
    #[cfg(test)]
    pub fn current_state(&self) -> Result<PersistedAppState, ControlApiError> {
        Ok(self.read_state()?.clone())
    }

    pub fn replace_state(
        &self,
        mut state: PersistedAppState,
    ) -> Result<PersistedAppState, ControlApiError> {
        observers::refresh_sidebar_snapshots(&mut state);
        self.store_state(state)
    }

    pub fn store_state(
        &self,
        state: PersistedAppState,
    ) -> Result<PersistedAppState, ControlApiError> {
        let mut guard = self.write_state()?;
        *guard = state.clone();
        Ok(state)
    }

    pub fn summary(&self) -> Result<StateSummary, ControlApiError> {
        let state = self.read_state()?;
        Ok(StateSummary {
            active_workspace_id: state.active_workspace_id.clone(),
            workspace_count: state.workspaces.len(),
        })
    }

    pub fn focus_workspace(
        &self,
        workspace_id: &str,
    ) -> Result<WorkspaceFocusResponse, ControlApiError> {
        let mut state = self.write_state()?;
        let workspace_id = state
            .workspaces
            .iter()
            .find(|workspace| workspace.id == workspace_id)
            .map(|workspace| workspace.id.clone())
            .ok_or_else(|| {
                ControlApiError::NotFound(format!("workspace `{workspace_id}` not found"))
            })?;

        state.active_workspace_id = Some(workspace_id.clone());
        Ok(WorkspaceFocusResponse { workspace_id })
    }

    pub fn focus_pane(&self, pane_id: &str) -> Result<PaneFocusResponse, ControlApiError> {
        let mut state = self.write_state()?;
        let workspace_index = find_workspace_index_for_pane(&state, pane_id)?;
        let workspace_id = {
            let workspace = &mut state.workspaces[workspace_index];
            workspace.active_pane_id = pane_id.to_string();
            workspace.id.clone()
        };
        state.active_workspace_id = Some(workspace_id.clone());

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
        let workspace_index = find_workspace_index_for_pane(&state, pane_id)?;
        let workspace_id = {
            let workspace = &mut state.workspaces[workspace_index];
            let pane = workspace
                .panes
                .get_mut(pane_id)
                .ok_or_else(|| ControlApiError::NotFound(format!("pane `{pane_id}` not found")))?;

            pane.status = payload.status.into();
            pane.status_reason = payload.reason.clone();
            observers::refresh_workspace_snapshot(workspace);
            workspace.id.clone()
        };

        Ok(PaneStatusResponse {
            pane_id: pane_id.to_string(),
            workspace_id,
            status: payload.status,
            reason: payload.reason,
        })
    }

    fn read_state(&self) -> Result<RwLockReadGuard<'_, PersistedAppState>, ControlApiError> {
        self.inner
            .read()
            .map_err(|_| ControlApiError::Internal("control state lock poisoned".to_string()))
    }

    fn write_state(&self) -> Result<RwLockWriteGuard<'_, PersistedAppState>, ControlApiError> {
        self.inner
            .write()
            .map_err(|_| ControlApiError::Internal("control state lock poisoned".to_string()))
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

pub fn router(state: LocalControlState) -> Router {
    Router::new()
        .route("/api/panes/{pane_id}/status", post(set_pane_status))
        .route("/api/panes/{pane_id}/focus", post(focus_pane))
        .route(
            "/api/workspaces/{workspace_id}/focus",
            post(focus_workspace),
        )
        .route("/api/state/summary", get(state_summary))
        .with_state(state)
}

async fn set_pane_status(
    State(state): State<LocalControlState>,
    Path(pane_id): Path<String>,
    Json(payload): Json<PaneStatusPayload>,
) -> Result<Json<PaneStatusResponse>, ControlApiError> {
    Ok(Json(state.set_pane_status(&pane_id, payload)?))
}

async fn focus_pane(
    State(state): State<LocalControlState>,
    Path(pane_id): Path<String>,
) -> Result<Json<PaneFocusResponse>, ControlApiError> {
    Ok(Json(state.focus_pane(&pane_id)?))
}

async fn focus_workspace(
    State(state): State<LocalControlState>,
    Path(workspace_id): Path<String>,
) -> Result<Json<WorkspaceFocusResponse>, ControlApiError> {
    Ok(Json(state.focus_workspace(&workspace_id)?))
}

async fn state_summary(
    State(state): State<LocalControlState>,
) -> Result<Json<StateSummary>, ControlApiError> {
    Ok(Json(state.summary()?))
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::{LocalControlState, PaneStatusKind, PaneStatusPayload};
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
