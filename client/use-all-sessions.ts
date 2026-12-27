import { getPaseoClient } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createSessionReader, type HostSessions } from "./session-reader";
import { toSessionRow, type SessionRow } from "./timeline-model";
import { readUnlisted } from "./unlisted-source";

const PAGE_LIMIT = 200; // the daemon rejects larger pages
const MAX_PAGES = 50;

/** Every session a host has stored, archived and background ones and those of removed projects included. */
async function listAllSessions(hostId: string): Promise<HostSessions> {
  const { agents } = getPaseoClient(hostId);
  const unlisted = readUnlisted(hostId);
  const rows = new Map<string, SessionRow>();
  const complete = async (truncated: boolean): Promise<HostSessions> => {
    for (const { agent, project } of await unlisted) {
      const row = toSessionRow(hostId, { ...agent, pendingPermissions: [] }, project);
      if (!rows.has(row.key)) rows.set(row.key, row);
    }
    return { rows: [...rows.values()], truncated };
  };
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await agents.list({
      filter: { includeArchived: true, includeBackground: true },
      includeBackground: true,
      // Creation times never change, so sessions do not move between pages while reading.
      sort: [{ key: "created_at", direction: "desc" }],
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    for (const { agent, project } of result.entries) {
      if (agent.internal) continue;
      const row = toSessionRow(hostId, agent, project);
      rows.set(row.key, row);
    }
    if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) return complete(false);
    cursor = result.pageInfo.nextCursor;
  }
  return complete(true);
}

/** Shared by every opening of the screen, so coming back to it shows the last lists at once. */
const reader = createSessionReader(listAllSessions);

export interface AllSessions {
  rows: readonly SessionRow[];
  loading: boolean;
  /** Online hosts whose last read failed, with the reason. Their earlier rows stay. */
  errors: ReadonlyMap<string, string>;
  truncated: readonly string[];
  refresh: () => void;
}

const split = (key: string) => key.split(",").filter(Boolean);

/**
 * Sessions of `hostIds`. Hosts are read when they come online, when the app becomes active and on
 * `refresh`. A host that goes offline keeps its last list.
 */
export function useAllSessions(hostIds: readonly string[], onlineHostIds: readonly string[], active: boolean): AllSessions {
  const version = useSyncExternalStore(reader.subscribe, reader.version, reader.version);
  const hostKey = hostIds.join(",");
  const onlineKey = onlineHostIds.join(",");

  const refresh = useCallback(() => {
    for (const id of split(onlineKey)) void reader.read(id);
  }, [onlineKey]);

  // Whatever the app state says: an online host is never left unread.
  const wasOnline = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const online = new Set(split(onlineKey));
    for (const id of online) if (!wasOnline.current.has(id)) void reader.read(id);
    wasOnline.current = online;
  }, [onlineKey]);

  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  const wasActive = useRef(true);
  useEffect(() => {
    if (active && !wasActive.current) latestRefresh.current();
    wasActive.current = active;
  }, [active]);

  const state = useMemo(() => {
    const ids = split(hostKey);
    const online = split(onlineKey);
    const errors = new Map<string, string>();
    for (const id of online) {
      const error = reader.get(id)?.error;
      if (error) errors.set(id, error);
    }
    return {
      rows: ids.flatMap((id) => reader.get(id)?.rows ?? []),
      loading: online.some((id) => reader.get(id)?.loading ?? true),
      errors,
      truncated: ids.filter((id) => reader.get(id)?.truncated),
    };
    // `version` marks a finished read; the lists live in `reader`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostKey, onlineKey, version]);

  return { ...state, refresh };
}
