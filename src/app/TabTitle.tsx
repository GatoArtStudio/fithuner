import { useStore } from "zustand";
import { selectTabLocation } from "../directory-browsing";
import { connectionNameOf, useRemoteConnections } from "../remote-connections";
import { connectionIdOf, nameOf, serverPathOf } from "../shared/locations";
import { useWorkspace } from "../workspace";
import type { BrowsingSession } from "./browsing-session";

interface TabTitleProps {
  sessionId: string;
}

export function TabTitle({ sessionId }: TabTitleProps) {
  const session = useWorkspace<BrowsingSession, BrowsingSession | undefined>((state) => state.sessions[sessionId]);
  const location = useStore(session!.directoryBrowsingStore, selectTabLocation);
  const isTrashOpen = useStore(session!.trashViewStore, (state) => state.isOpen);
  const connections = useRemoteConnections((state) => state.connections);

  if (isTrashOpen) return "Trash";
  if (location === null) return "Loading…";
  const connectionId = connectionIdOf(location);
  if (connectionId !== null && serverPathOf(location) === "/") return connectionNameOf(connections, connectionId);
  return nameOf(location) || location;
}
