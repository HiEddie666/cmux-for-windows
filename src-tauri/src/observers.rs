use git2::{ErrorCode, Repository};
use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

use crate::models::{PersistedAppState, PersistedSidebarSnapshot, PersistedWorkspace};

pub fn collect_sidebar_snapshot(root_path: &str) -> PersistedSidebarSnapshot {
    let git_observation = observe_git(root_path);
    let ports_observation = observe_active_ports();
    let observed_at = observed_at_timestamp();

    collect_sidebar_snapshot_from(root_path, git_observation, ports_observation, observed_at)
}

fn collect_sidebar_snapshot_from(
    root_path: &str,
    git_observation: Result<GitObservation, String>,
    ports_observation: Result<Vec<u16>, String>,
    observed_at: String,
) -> PersistedSidebarSnapshot {
    let mut observation_errors = Vec::new();
    let (git_branch, git_dirty) = match git_observation {
        Ok(observation) => (observation.branch, observation.dirty),
        Err(error) => {
            observation_errors.push(error);
            (None, false)
        }
    };
    let mut active_ports = match ports_observation {
        Ok(ports) => ports,
        Err(error) => {
            observation_errors.push(error);
            Vec::new()
        }
    };

    active_ports.sort_unstable();
    active_ports.dedup();

    PersistedSidebarSnapshot {
        root_path: root_path.to_string(),
        git_branch,
        git_dirty,
        active_ports,
        session_summaries: Vec::new(),
        observation_errors,
        last_observed_at: Some(observed_at),
    }
}

#[derive(Debug)]
struct GitObservation {
    branch: Option<String>,
    dirty: bool,
}

fn observe_git(root_path: &str) -> Result<GitObservation, String> {
    let repository = match Repository::discover(root_path) {
        Ok(repository) => repository,
        Err(error) if error.code() == ErrorCode::NotFound => {
            return Ok(GitObservation {
                branch: None,
                dirty: false,
            });
        }
        Err(error) => {
            return Err(format!("failed to inspect git repository: {error}"));
        }
    };

    let statuses = repository
        .statuses(None)
        .map_err(|error| format!("failed to inspect git status: {error}"))?;
    let head = repository
        .head()
        .map_err(|error| format!("git HEAD unavailable: {error}"))?;
    if !head.is_branch() {
        return Err("git HEAD is detached".to_string());
    }

    let branch = head
        .shorthand()
        .map(str::to_string)
        .ok_or_else(|| "git HEAD branch name unavailable".to_string())?;

    Ok(GitObservation {
        branch: Some(branch),
        dirty: !statuses.is_empty(),
    })
}

fn observe_active_ports() -> Result<Vec<u16>, String> {
    get_sockets_info(AddressFamilyFlags::IPV4, ProtocolFlags::TCP)
        .map(|sockets| {
            sockets
                .into_iter()
                .filter_map(|socket| match socket.protocol_socket_info {
                    ProtocolSocketInfo::Tcp(tcp) => Some(tcp.local_port),
                    ProtocolSocketInfo::Udp(_) => None,
                })
                .collect()
        })
        .map_err(|error| format!("failed to inspect active ports: {error}"))
}

fn observed_at_timestamp() -> String {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .unwrap_or_else(|_| "1970-01-01T00:00:00Z".to_string())
}

pub fn refresh_sidebar_snapshots(state: &mut PersistedAppState) {
    for workspace in &mut state.workspaces {
        refresh_workspace_snapshot(workspace);
    }
}

pub fn refresh_workspace_snapshot(workspace: &mut PersistedWorkspace) {
    let mut snapshot = collect_sidebar_snapshot(&workspace.root_path);
    snapshot.session_summaries = workspace
        .panes
        .values()
        .map(|pane| pane.session_summary())
        .collect();
    workspace.sidebar_snapshot = snapshot;
}

#[cfg(test)]
mod tests {
    use super::collect_sidebar_snapshot_from;

    #[test]
    fn marks_snapshot_as_degraded_and_timestamped_when_observers_fail() {
        let snapshot = collect_sidebar_snapshot_from(
            "C:/repo",
            Err("git unavailable".to_string()),
            Err("ports unavailable".to_string()),
            "2026-04-22T00:00:00Z".to_string(),
        );

        assert_eq!(
            snapshot.last_observed_at.as_deref(),
            Some("2026-04-22T00:00:00Z")
        );
        assert_eq!(
            snapshot.observation_errors,
            vec![
                "git unavailable".to_string(),
                "ports unavailable".to_string()
            ]
        );
    }
}
