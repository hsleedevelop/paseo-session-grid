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
    agents: z.array(z.object({ id: z.string(), leftMs: z.number(), ttlMs: z.number(), tokens: z.number().nullable() })),
  }),
});

export interface CacheExpiry {
  expiresAt: number;
  ttlMs: number;
}

/** A session's cache with what it holds. */
export interface CacheEntry extends CacheExpiry {
  /** Tokens the next prompt would have to send again after it expires; null when unknown. */
  tokens: number | null;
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

interface TranscriptRow {
  type?: string;
  subtype?: string;
  isSidechain?: boolean;
  message?: { model?: string; usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } };
}

/**
 * How many tokens a session's last request left in the cache, from the end of its Claude transcript.
 * Paseo knows a context size too, but forgets it when the session's runtime closes.
 */
export function cachedTokens(tail: string): number | null {
  const lines = tail.split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    let row: TranscriptRow;
    try {
      row = JSON.parse(lines[index]!) as TranscriptRow;
    } catch {
      continue; // the first line is usually cut
    }
    // Compacted since the last request, so its size no longer says what the next one sends.
    if (row?.type === "system" && row.subtype === "compact_boundary") return null;
    const usage = row?.message?.usage;
    // Subagents have their own cache, and synthetic replies made no request.
    if (row?.type !== "assistant" || row.isSidechain || !usage || row.message?.model === "<synthetic>") continue;
    return (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  }
  return null;
}
