import type { WorkspaceStore } from "../workspace";
import type { BrowsingSession } from "./browsing-session";

interface BindRemoteConnectionsDependencies {
  workspaceStore: WorkspaceStore<BrowsingSession>;
  /** Reloads the saved connections, so the sidebar stops showing a server that just dropped. */
  load: () => Promise<void>;
}

/** Reloads the connections whenever a tab becomes disconnected. Loading does not change tabs, so this cannot loop. */
export function bindRemoteConnections({ workspaceStore, load }: BindRemoteConnectionsDependencies): () => void {
  const stopFollowingDirectory = new Map<string, () => void>();

  function followSessions() {
    const sessions = Object.values(workspaceStore.getState().sessions);
    const liveIds = new Set(sessions.map((session) => session.id));
    for (const [sessionId, stop] of stopFollowingDirectory) {
      if (liveIds.has(sessionId)) continue;
      stop();
      stopFollowingDirectory.delete(sessionId);
    }
    for (const session of sessions) {
      if (stopFollowingDirectory.has(session.id)) continue;
      stopFollowingDirectory.set(
        session.id,
        session.directoryBrowsingStore.subscribe((state, previous) => {
          if (state.disconnectedPath !== null && previous.disconnectedPath === null) void load();
        }),
      );
    }
  }

  const stopFollowingWorkspace = workspaceStore.subscribe((state, previous) => {
    if (state.sessions !== previous.sessions) followSessions();
  });
  followSessions();

  return () => {
    stopFollowingWorkspace();
    stopFollowingDirectory.forEach((stop) => stop());
    stopFollowingDirectory.clear();
  };
}
