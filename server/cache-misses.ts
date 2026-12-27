import { createReadStream } from "node:fs";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { requestOf } from "../shared/cache.ts";
import { isSessionId, transcriptPath } from "./claude-files.ts";

/** A request after the cache had expired, which sent again what the one before it had cached. */
export interface CacheMiss {
  at: string;
  /** Tokens that were cached and were not read back. */
  tokens: number;
  /** Time since the request before. */
  idleMs: number;
}

/** Below this share read back, the cache counts as lost; the start of a prompt is often shared with other sessions. */
const KEPT_SHARE = 0.5;

/** Finds the misses in a Claude transcript given line by line. */
export function createMissReader() {
  const misses: CacheMiss[] = [];
  const seen = new Set<string>();
  let last: { at: number; model: string | null; tokens: number; ttlMs: number | null } | null = null;
  return {
    misses,
    line(text: string) {
      // Most lines are neither, and parsing them all would take several times as long.
      if (text.includes('"subtype":"compact_boundary"')) {
        // The next request sends a new, short context: nothing was missed.
        last = null;
        return;
      }
      if (!text.includes('"usage"')) return;
      let request: ReturnType<typeof requestOf>;
      try {
        request = requestOf(JSON.parse(text));
      } catch {
        return;
      }
      // One reply is written as several lines with the same usage.
      if (!request?.at || (request.id !== null && seen.has(request.id))) return;
      if (request.id !== null) seen.add(request.id);
      const at = Date.parse(request.at);
      // Another model has its own cache, so switching is no miss either.
      const idleMs = last ? at - last.at : 0;
      if (last && last.ttlMs !== null && idleMs > last.ttlMs && last.model === request.model && request.read < last.tokens * KEPT_SHARE) {
        misses.push({ at: request.at, tokens: last.tokens - request.read, idleMs });
      }
      last = { at, model: request.model, tokens: request.tokens, ttlMs: request.ttlMs ?? last?.ttlMs ?? null };
    },
  };
}

interface Reading {
  /** Of the transcript when it was read; 0 without one, and `OUTDATED` when it has to be read again. */
  size: number;
  misses: CacheMiss[];
}

/** Raised when the same transcript would give other misses than before. */
const VERSION = 2;
const OUTDATED = -1;

/** Saved readings. Those of an older version stay until their transcript is read again, or for good when it is gone. */
function parseReadings(text: string): Map<string, Reading> {
  const saved = JSON.parse(text) as { version: number; sessions: Record<string, Reading> };
  if (saved.version === VERSION) return new Map(Object.entries(saved.sessions));
  // 1.13.0 kept a bare record, and also misses before the cache had expired.
  const old = saved as unknown as Record<string, { misses: (CacheMiss & { expired: boolean })[] }>;
  return new Map(
    Object.entries(old).map(([key, { misses }]) => [
      key,
      { size: OUTDATED, misses: misses.filter(({ expired }) => expired).map(({ at, tokens, idleMs }) => ({ at, tokens, idleMs })) },
    ]),
  );
}

interface Session {
  id: string;
  provider: string;
  cwd: string;
  persistence?: { sessionId?: string } | null;
}

/**
 * Misses of this host's Claude sessions, read from their transcripts and kept in `file`, because
 * Claude Code deletes old transcripts. A transcript is read again only when its size changed.
 */
export function createMissIndex(file: string) {
  /** By `agentId/sessionId`: a cleared chat goes on under a new Claude session. */
  let known = new Map<string, Reading>();
  const unread = new Set<string>();
  let running: Promise<void> | null = null;
  let stopped = false;
  const ready = readFile(file, "utf8").then(
    (text) => {
      known = parseReadings(text);
    },
  ).catch(() => {
    // The first run, or a broken file: read everything again.
  });

  const readAll = async (sessions: readonly Session[]) => {
    await ready;
    let changed = false;
    for (const { id, cwd, persistence } of sessions) {
      if (stopped) return;
      const key = `${id}/${persistence!.sessionId!}`;
      try {
        const path = await transcriptPath(cwd, persistence!.sessionId!);
        const { size } = await stat(path);
        if (known.get(key)?.size === size) continue;
        const reader = createMissReader();
        for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) reader.line(line);
        known.set(key, { size, misses: reader.misses });
        changed = true;
      } catch {
        // No transcript (deleted, or never written): what was read before stays. A session without
        // any is noted, or it would count as unread forever.
        const before = known.get(key);
        if (!before || before.size === OUTDATED) {
          known.set(key, { size: 0, misses: before?.misses ?? [] });
          changed = true;
        }
      } finally {
        unread.delete(id);
      }
    }
    if (!changed) return;
    try {
      await writeFile(`${file}.tmp`, JSON.stringify({ version: VERSION, sessions: Object.fromEntries(known) }));
      await rename(`${file}.tmp`, file);
    } catch (error) {
      console.error(`[grid-view] cache misses not saved: ${String(error)}`);
    }
  };

  return {
    /** Reads what is new, one transcript at a time. Waits for it only when no session is read for the first time. */
    async sync(sessions: readonly Session[]) {
      if (running) return;
      await ready;
      const claude = sessions.filter(({ provider, persistence }) => provider === "claude" && persistence?.sessionId && isSessionId(persistence.sessionId));
      for (const { id, persistence } of claude) if ((known.get(`${id}/${persistence!.sessionId!}`)?.size ?? OUTDATED) === OUTDATED) unread.add(id);
      running = readAll(claude).finally(() => {
        running = null;
        unread.clear();
      });
      if (unread.size === 0) await running;
    },
    /** Sessions never read before that are still to be read. */
    unread: () => unread.size,
    *all(): Generator<{ agentId: string; miss: CacheMiss }> {
      for (const [key, { misses }] of known) {
        const agentId = key.slice(0, key.indexOf("/"));
        for (const miss of misses) yield { agentId, miss };
      }
    },
    stop() {
      stopped = true;
    },
  };
}
