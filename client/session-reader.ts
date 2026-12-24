import type { SessionRow } from "./timeline-model";

export interface HostSessions {
  rows: SessionRow[];
  /** The host has more sessions than one read covers. */
  truncated: boolean;
}

export interface HostRead extends HostSessions {
  loading: boolean;
  /** Why the last read failed. The rows are then from the read before. */
  error: string | null;
}

const NEVER_READ: HostRead = { rows: [], truncated: false, loading: false, error: null };

/**
 * The last session list of each host. A list is only ever replaced by a newer successful read, so a
 * connection that drops and returns, or a read that fails, never empties the screen.
 */
export function createSessionReader(list: (hostId: string) => Promise<HostSessions>, confirmEmptyMs = 2_000) {
  const hosts = new Map<string, HostRead>();
  const latest = new Map<string, number>();
  const listeners = new Set<() => void>();
  let version = 0;

  const set = (hostId: string, patch: Partial<HostRead>) => {
    hosts.set(hostId, { ...(hosts.get(hostId) ?? NEVER_READ), ...patch });
    version++;
    for (const listener of listeners) listener();
  };

  async function read(hostId: string): Promise<void> {
    const token = (latest.get(hostId) ?? 0) + 1;
    latest.set(hostId, token);
    const superseded = () => latest.get(hostId) !== token;
    set(hostId, { loading: true });
    try {
      let result = await list(hostId);
      // Sessions rarely all go at once; a host that has just come back may not list them yet.
      if (result.rows.length === 0 && !superseded() && hosts.get(hostId)!.rows.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, confirmEmptyMs));
        if (!superseded()) result = await list(hostId);
      }
      if (!superseded()) set(hostId, { ...result, loading: false, error: null });
    } catch (error) {
      if (!superseded()) set(hostId, { loading: false, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    read,
    /** Undefined until the host is first read. */
    get: (hostId: string): HostRead | undefined => hosts.get(hostId),
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
