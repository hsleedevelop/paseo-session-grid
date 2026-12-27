import { defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** What hs-dev's Claude Code mod writes for each session, as far as this plugin reads it. */
const modSnapshot = z.object({
  v: z.literal(1),
  writtenAt: z.number(),
  cache: z.object({ anchorAt: z.number(), ttlMs: z.number() }).nullable(),
});

/** The prompt cache times of one host's sessions, sent again whenever one changes. */
export const cacheSubscription = defineSubscription({
  name: "cache.watch",
  input: z.object({}),
  event: z.object({
    /** The host has the mod's snapshots. Without them there is nothing to sort by. */
    available: z.boolean(),
    /** Time left rather than the expiry time, so the host's clock does not matter. */
    agents: z.array(z.object({ id: z.string(), leftMs: z.number(), ttlMs: z.number() })),
  }),
});

export interface CacheExpiry {
  expiresAt: number;
  ttlMs: number;
}

/**
 * When a session's prompt cache expires, from the text of its snapshot. Null when that is unknown:
 * no cache yet, an unreadable file, or a prompt sent after the last write, when the mod stopped writing.
 */
export function cacheExpiry(text: string, running: boolean, lastUserMessageAt: string | null): CacheExpiry | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null; // half written
  }
  const { data } = modSnapshot.safeParse(json);
  if (!data?.cache) return null;
  if (!running && lastUserMessageAt && Date.parse(lastUserMessageAt) > data.writtenAt) return null;
  return { expiresAt: data.cache.anchorAt + data.cache.ttlMs, ttlMs: data.cache.ttlMs };
}
