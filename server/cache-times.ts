import type { PluginServerContext, PluginSubscriptionContext } from "@getpaseo/plugin/server";
import { open, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { cachedTokens, cacheExpiry, cacheSubscription, type CacheEntry } from "../shared/cache";

type Paseo = PluginSubscriptionContext["paseo"];

const POLL_MS = 5_000;
/** The longest prompt cache lasts an hour; a session untouched for longer has none. */
const MAX_AGE_MS = 65 * 60_000;
const PAGE_LIMIT = 200; // the daemon rejects larger pages

const TAIL_BYTES = 256 * 1024;

const configDir = () => process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
const snapshotDir = () => join(configDir(), "hs-dev", "paseo-band");

/** The last reading of each transcript, so an unchanged one is not read again every round. */
const readings = new Map<string, { size: number; tokens: number | null }>();

/** Claude Code names a project's folder after the directory the session started in, symlinks resolved. */
async function readTokens(cwd: string, sessionId: string): Promise<number | null> {
  try {
    const path = join(configDir(), "projects", (await realpath(cwd)).replace(/[^A-Za-z0-9]/g, "-"), `${sessionId}.jsonl`);
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      const last = readings.get(path);
      if (last?.size === size) return last.tokens;
      const start = Math.max(0, size - TAIL_BYTES);
      const { buffer, bytesRead } = await file.read(Buffer.alloc(size - start), 0, size - start, start);
      const tokens = cachedTokens(buffer.toString("utf8", 0, bytesRead));
      readings.set(path, { size, tokens });
      return tokens;
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

/** Live caches by agent id, for this host's Claude sessions that are not archived. */
async function readCaches(paseo: Paseo): Promise<Map<string, CacheEntry>> {
  const { entries } = await paseo.agents.list({
    filter: { includeBackground: true },
    includeBackground: true,
    sort: [{ key: "updated_at", direction: "desc" }],
    page: { limit: PAGE_LIMIT },
  });
  const now = Date.now();
  const found = new Map<string, CacheEntry>();
  await Promise.all(
    entries.map(async ({ agent }) => {
      const sessionId = agent.persistence?.sessionId;
      if (agent.provider !== "claude" || !sessionId || !/^[A-Za-z0-9-]+$/.test(sessionId)) return;
      if (now - Date.parse(agent.updatedAt) > MAX_AGE_MS) return;
      const text = await readFile(join(snapshotDir(), `${sessionId}.json`), "utf8").catch(() => null);
      const expiry = text === null ? null : cacheExpiry(text, agent.status === "running", agent.lastUserMessageAt ?? null);
      if (expiry && expiry.expiresAt > now) found.set(agent.id, { ...expiry, tokens: await readTokens(agent.cwd, sessionId) });
    }),
  );
  return found;
}

export function registerCacheTimes(server: PluginServerContext) {
  server.handle(cacheSubscription, (_input, { paseo, push, signal }) => {
    let sent: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const available = await stat(snapshotDir()).then(() => true, () => false);
        const caches = available ? await readCaches(paseo) : new Map<string, CacheEntry>();
        const next = JSON.stringify([available, [...caches].sort(([a], [b]) => a.localeCompare(b))]);
        if (next !== sent && !signal.aborted) {
          const now = Date.now();
          await push({ available, agents: [...caches].map(([id, { expiresAt, ttlMs, tokens }]) => ({ id, leftMs: expiresAt - now, ttlMs, tokens })) });
          sent = next;
        }
      } catch {
        // The daemon did not answer; the next round reads again.
      }
      if (!signal.aborted) timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => clearTimeout(timer);
  });
}
