import { useAgents, useHosts } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef } from "react";
import { agentStatusFilter } from "./filters";
import { withLiveStates } from "./timeline-model";
import { useAllSessions } from "./use-all-sessions";
import { useAppActive } from "./use-app-active";
import { liveKey, useHostAgents } from "./use-host-agents";

const REREAD_DELAY_MS = 800;

export type LiveSessions = ReturnType<typeof useLiveSessions>;

/** Every stored session of every host with the status the grid shows, read again when statuses change. */
export function useLiveSessions() {
  const hosts = useHosts();
  const onlineHostIds = useMemo(() => hosts.filter((h) => h.status === "online").map((h) => h.serverId), [hosts]);
  const hostIds = useMemo(() => hosts.map((h) => h.serverId), [hosts]);
  const appActive = useAppActive();
  const { rows: listed, loading, errors, truncated, refresh } = useAllSessions(hostIds, onlineHostIds, appActive);
  const live = useHostAgents(onlineHostIds, appActive);
  const statusGroups = useAgents({ hosts: onlineHostIds, groupBy: (agent) => agentStatusFilter(agent, live) });
  /** Changes when a session starts, stops, needs something, appears or is archived, not on every output. */
  const statusKey = statusGroups
    .map((group) => `${group.key}:${group.items.map((ref) => ref.key).sort().join(",")}`)
    .sort()
    .join("|");
  const rows = useMemo(
    () => withLiveStates(listed, new Map(statusGroups.flatMap((group) => group.items.map((ref) => [liveKey(ref.hostId, ref.id), group.key] as const)))),
    // `statusGroups` is read through statusKey, so an unchanged grouping keeps the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listed, statusKey],
  );
  const readFor = useRef(statusKey);
  useEffect(() => {
    if (!appActive || readFor.current === statusKey) return;
    const timer = setTimeout(() => {
      readFor.current = statusKey;
      refresh();
    }, REREAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [statusKey, appActive, refresh]);
  return { hosts, hostIds, onlineHostIds, rows, loading, errors, truncated, refresh };
}
