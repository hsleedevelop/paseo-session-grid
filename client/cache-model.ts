/** Pure logic of prompt cache times on cards and rows. */
import type { CacheEntry } from "../shared/cache";

/**
 * How a list is sorted by prompt cache: least or most time left first, or `loss`, the caches about to
 * expire first and the largest first among them. Null leaves the list's own order.
 */
export type CacheSort = "low" | "high" | "loss" | null;

export interface CacheLeft extends CacheEntry {
  /** Time left, rounded up so a live cache never says 0, and the size when it is known. */
  text: string;
  /** Under a fifth of its lifetime left, the point where hs-dev's own band turns yellow. */
  soon: boolean;
}

const sizeLabel = (tokens: number) => (tokens >= 999_500 ? `${(tokens / 1_000_000).toFixed(1)}M` : `${Math.ceil(tokens / 1_000)}K`);

/** The caches that are still live, by agent id. */
export function liveCaches(caches: Iterable<readonly [string, CacheEntry]>, now: number): Map<string, CacheLeft> {
  const live = new Map<string, CacheLeft>();
  for (const [id, cache] of caches) {
    const left = cache.expiresAt - now;
    // Another host's copy of the plugin can be older and send no size.
    const size = cache.tokens ? ` · ${sizeLabel(cache.tokens)}` : "";
    if (left > 0) live.set(id, { ...cache, text: `${Math.ceil(left / 60_000)}m${size}`, soon: left < cache.ttlMs * 0.2 });
  }
  return live;
}

/** "Most to lose" for two sessions that may have no live cache; those without one come last. */
export const compareLoss = (a: CacheLeft | undefined, b: CacheLeft | undefined): number =>
  a && b ? ORDER.loss(a, b) : Number(b !== undefined) - Number(a !== undefined);

const CYCLE: readonly CacheSort[] = [null, "low", "high", "loss"];
export const nextCacheSort = (sort: CacheSort): CacheSort => CYCLE[(CYCLE.indexOf(sort) + 1) % CYCLE.length]!;

const soonest = (a: CacheLeft, b: CacheLeft) => a.expiresAt - b.expiresAt;
const ORDER: Record<NonNullable<CacheSort>, (a: CacheLeft, b: CacheLeft) => number> = {
  low: soonest,
  high: (a, b) => soonest(b, a),
  loss: (a, b) => Number(b.soon) - Number(a.soon) || (b.tokens ?? 0) - (a.tokens ?? 0) || soonest(a, b),
};

/**
 * Items with a live cache first, in the chosen order. The others keep theirs after them in every
 * order, because an expired or unknown cache is neither the least nor the most.
 */
export function splitByCache<Item>(
  items: readonly Item[],
  sort: CacheSort,
  cacheOf: (item: Item) => CacheLeft | undefined,
): { cached: Item[]; rest: Item[] } {
  if (sort === null) return { cached: [], rest: [...items] };
  const cached = items.flatMap((item) => {
    const cache = cacheOf(item);
    return cache ? [{ item, cache }] : [];
  });
  return {
    cached: cached.sort((a, b) => ORDER[sort](a.cache, b.cache)).map(({ item }) => item),
    rest: items.filter((item) => !cacheOf(item)),
  };
}

/** A session in line for "next expiring". */
export interface Expiring {
  /** `hostId/agentId`. */
  key: string;
  expiresAt: number;
}

/**
 * The session after the one opened last, soonest to expire first, wrapping around. One that was
 * prompted since has a fresh cache at the end of the line, so the soonest is next again.
 */
export function nextExpiring(sessions: readonly Expiring[], cursor: Expiring | null): Expiring | null {
  const queue = [...sessions].sort((a, b) => a.expiresAt - b.expiresAt || a.key.localeCompare(b.key));
  // By key first: a host sends time left, so the same expiry is off by some milliseconds each time.
  const last = queue.findIndex(({ key }) => key === cursor?.key);
  const next = last >= 0 ? queue[last + 1] : cursor ? queue.find(({ expiresAt }) => expiresAt > cursor.expiresAt) : undefined;
  return next ?? queue[0] ?? null;
}
