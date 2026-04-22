use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum PaneStatus {
    #[default]
    Idle,
    Running,
    NeedsInput,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum ShellType {
    #[default]
    Powershell,
    Cmd,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SplitDirection {
    Horizontal,
    Vertical,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum PersistedLayoutNode {
    Pane {
        #[serde(rename = "paneId")]
        pane_id: String,
    },
    Split {
        id: String,
        direction: SplitDirection,
        ratio: f64,
        first: Box<PersistedLayoutNode>,
        second: Box<PersistedLayoutNode>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedPaneRecord {
    pub id: String,
    pub workspace_id: String,
    pub shell_type: ShellType,
    pub title: String,
    pub status: PaneStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    pub created_at: String,
}

impl PersistedPaneRecord {
    pub fn session_summary(&self) -> PersistedSessionSummary {
        PersistedSessionSummary {
            pane_id: self.id.clone(),
            shell_type: self.shell_type,
            status: self.status,
            reason: self.status_reason.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedSessionSummary {
    pub pane_id: String,
    pub shell_type: ShellType,
    pub status: PaneStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PersistedSidebarSnapshot {
    pub root_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub git_branch: Option<String>,
    pub git_dirty: bool,
    #[serde(default)]
    pub active_ports: Vec<u16>,
    #[serde(default)]
    pub session_summaries: Vec<PersistedSessionSummary>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub observation_errors: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_observed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedWorkspace {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub layout_tree: PersistedLayoutNode,
    pub panes: BTreeMap<String, PersistedPaneRecord>,
    pub active_pane_id: String,
    pub sidebar_snapshot: PersistedSidebarSnapshot,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedSidebarState {
    #[serde(default)]
    pub is_open: bool,
}

impl Default for PersistedSidebarState {
    fn default() -> Self {
        Self { is_open: true }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersistedAppState {
    #[serde(default)]
    pub workspaces: Vec<PersistedWorkspace>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_workspace_id: Option<String>,
    #[serde(default = "default_next_workspace_number")]
    pub next_workspace_number: usize,
    #[serde(default)]
    pub sidebar: PersistedSidebarState,
}

const fn default_next_workspace_number() -> usize {
    1
}

impl Default for PersistedAppState {
    fn default() -> Self {
        Self {
            workspaces: Vec::new(),
            active_workspace_id: None,
            next_workspace_number: default_next_workspace_number(),
            sidebar: PersistedSidebarState::default(),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SessionEndReason {
    Closed,
    Exited,
    Failed,
    Disconnected,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PaneSessionExitEvent {
    pub kind: SessionEndReason,
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<u32>,
}
