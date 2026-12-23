import { getPaseoClient } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toSessionRow, type SessionRow } from "./timeline-model";

const PAGE_LIMIT = 200; // the daemon rejects larger pages
const MAX_PAGES = 50;

interface HostSessions {
  rows: SessionRow[];
  /** The host has more sessions than the page cap reads. */
  truncated: boolean;
}

/** The last read of each host, so coming back to the screen shows it at once. */
const cache = new Map<string, HostSessions>();

/** Every session a host has stored, archived and background ones included. */
async function listAllSessions(hostId: string): Promise<HostSessions> {
  const { agents } = getPaseoClient(hostId);
  const rows = new Map<string, SessionRow>();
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
    if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) return { rows: [...rows.values()], truncated: false };
    cursor = result.pageInfo.nextCursor;
  }
  return { rows: [...rows.values()], truncated: true };
}

export interface AllSessions {
  rows: readonly SessionRow[];
  loading: boolean;
  /** Hosts whose last read failed, with the reason. Their earlier rows stay. */
  errors: ReadonlyMap<string, string>;
  truncated: readonly string[];
  refresh: () => void;
}

/** Sessions of `hostIds`, read when the screen opens, when the app becomes active and on `refresh`. */
export function useAllSessions(hostIds: readonly string[], active: boolean): AllSessions {
  const hostKey = hostIds.join(",");
  const [state, setState] = useState<Omit<AllSessions, "refresh">>(() => ({
    rows: hostIds.flatMap((id) => cache.get(id)?.rows ?? []),
    loading: true,
    errors: new Map(),
    truncated: [],
  }));
  const latest = useRef(0);

  const refresh = useCallback(() => {
    const read = ++latest.current;
    const ids = hostKey === "" ? [] : hostKey.split(",");
    const errors = new Map<string, string>();
    let left = ids.length;
    // Shown per host as it answers, so a slow host does not hold back the others.
    const show = () => {
      if (read !== latest.current) return;
      setState({
        rows: ids.flatMap((id) => cache.get(id)?.rows ?? []),
        loading: left > 0,
        errors: new Map(errors),
        truncated: ids.filter((id) => cache.get(id)?.truncated),
      });
    };
    show();
    for (const id of ids) {
      listAllSessions(id)
        .then((sessions) => void cache.set(id, sessions))
        .catch((error: unknown) => void errors.set(id, error instanceof Error ? error.message : String(error)))
        .finally(() => {
          left--;
          show();
        });
    }
  }, [hostKey]);

  useEffect(() => {
    if (active) refresh();
  }, [active, refresh]);
  useEffect(() => () => void latest.current++, []);

  return { ...state, refresh };
}
