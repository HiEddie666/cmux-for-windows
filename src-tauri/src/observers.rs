use git2::Repository;
use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo};

use crate::models::{PersistedAppState, PersistedSidebarSnapshot, PersistedWorkspace};

pub fn collect_sidebar_snapshot(root_path: &str) -> PersistedSidebarSnapshot {
    let repository = Repository::discover(root_path).ok();
    let git_branch = repository
        .as_ref()
        .and_then(|repo| repo.head().ok())
        .and_then(|head| head.shorthand().map(str::to_string));
    let git_dirty = repository
        .as_ref()
        .and_then(|repo| repo.statuses(None).ok())
        .is_some_and(|statuses| !statuses.is_empty());
    let mut active_ports = get_sockets_info(AddressFamilyFlags::IPV4, ProtocolFlags::TCP)
        .map(|sockets| {
            sockets
                .into_iter()
                .filter_map(|socket| match socket.protocol_socket_info {
                    ProtocolSocketInfo::Tcp(tcp) => Some(tcp.local_port),
                    ProtocolSocketInfo::Udp(_) => None,
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    active_ports.sort_unstable();
    active_ports.dedup();

    PersistedSidebarSnapshot {
        root_path: root_path.to_string(),
        git_branch,
        git_dirty,
        active_ports,
        session_summaries: Vec::new(),
        last_observed_at: None,
    }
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
