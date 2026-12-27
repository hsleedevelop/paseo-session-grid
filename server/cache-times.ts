import type { PluginServerContext, PluginSubscriptionContext } from "@getpaseo/plugin/server";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { cacheExpiry, cacheSubscription, type CacheExpiry } from "../shared/cache";

type Paseo = PluginSubscriptionContext["paseo"];

const POLL_MS = 5_000;
/** The longest prompt cache lasts an hour; a session untouched for longer has none. */
const MAX_AGE_MS = 65 * 60_000;
const PAGE_LIMIT = 200; // the daemon rejects larger pages

const snapshotDir = () => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "hs-dev", "paseo-band");

/** Cache expiry by agent id, for this host's Claude sessions that are not archived. */
async function readExpiries(paseo: Paseo): Promise<Map<string, CacheExpiry>> {
  const { entries } = await paseo.agents.list({
    filter: { includeBackground: true },
    includeBackground: true,
    sort: [{ key: "updated_at", direction: "desc" }],
    page: { limit: PAGE_LIMIT },
  });
  const now = Date.now();
  const found = new Map<string, CacheExpiry>();
  await Promise.all(
    entries.map(async ({ agent }) => {
      const sessionId = agent.persistence?.sessionId;
      if (agent.provider !== "claude" || !sessionId || !/^[A-Za-z0-9-]+$/.test(sessionId)) return;
      if (now - Date.parse(agent.updatedAt) > MAX_AGE_MS) return;
      const text = await readFile(join(snapshotDir(), `${sessionId}.json`), "utf8").catch(() => null);
      const expiry = text === null ? null : cacheExpiry(text, agent.status === "running", agent.lastUserMessageAt ?? null);
      if (expiry && expiry.expiresAt > now) found.set(agent.id, expiry);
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
        const expiries = available ? await readExpiries(paseo) : new Map<string, CacheExpiry>();
        const next = JSON.stringify([available, [...expiries].sort(([a], [b]) => a.localeCompare(b))]);
        if (next !== sent && !signal.aborted) {
          const now = Date.now();
          await push({ available, agents: [...expiries].map(([id, { expiresAt, ttlMs }]) => ({ id, leftMs: expiresAt - now, ttlMs })) });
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
