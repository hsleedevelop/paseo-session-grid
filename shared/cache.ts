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

interface TokenCounts {
  input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

interface TranscriptRow {
  type?: string;
  subtype?: string;
  isSidechain?: boolean;
  timestamp?: string;
  requestId?: string;
  message?: {
    id?: string;
    model?: string;
    usage?: TokenCounts & {
      cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
      iterations?: (TokenCounts & { type?: string })[] | null;
    };
  };
}

/**
 * The model request behind a line of a Claude transcript, or null. Subagents have their own cache,
 * and synthetic replies made no request.
 */
export function requestOf(row: TranscriptRow | null) {
  const usage = row?.message?.usage;
  if (row?.type !== "assistant" || row.isSidechain || !usage || row.message?.model === "<synthetic>") return null;
  // A server-side tool such as the advisor runs the model again within one reply, and the reply's own
  // figures are the sum of the runs: twice the prompt. What was read back is the first run's, what
  // stays cached the last one's.
  const runs = usage.iterations?.filter(({ type }) => type === "message") ?? [];
  const first = runs[0] ?? usage;
  const last = runs[runs.length - 1] ?? usage;
  const written = usage.cache_creation;
  return {
    id: row.requestId ?? row.message?.id ?? null,
    at: row.timestamp ?? null,
    model: row.message?.model ?? null,
    read: first.cache_read_input_tokens ?? 0,
    /** The whole prompt, which the request leaves in the cache. */
    tokens: (last.input_tokens ?? 0) + (last.cache_read_input_tokens ?? 0) + (last.cache_creation_input_tokens ?? 0),
    /** How long what it wrote lasts; null when it only read, which keeps the lifetime it had. */
    ttlMs: written?.ephemeral_1h_input_tokens ? 3_600_000 : written?.ephemeral_5m_input_tokens ? 300_000 : null,
  };
}

/**
 * How many tokens a session's last request left in the cache, from the end of its Claude transcript.
 * Paseo knows a context size too, but forgets it when the session's runtime closes.
 */
export function cachedTokens(tail: string): number | null {
  const lines = tail.split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    let row: TranscriptRow | null;
    try {
      row = JSON.parse(lines[index]!) as TranscriptRow | null;
    } catch {
      continue; // the first line is usually cut
    }
    // Compacted since the last request, so its size no longer says what the next one sends.
    if (row?.type === "system" && row.subtype === "compact_boundary") return null;
    const request = requestOf(row);
    if (request) return request.tokens;
  }
  return null;
}
