/** Pure logic of prompt cache times on cards and rows. */
import type { CacheExpiry } from "../shared/cache";

/** Which end comes first when a list is sorted by cache time left; null leaves the list's own order. */
export type CacheSort = "low" | "high" | null;

export interface CacheLeft extends CacheExpiry {
  /** Rounded up, so a cache that is still live never says 0. */
  text: string;
  /** Under a fifth of its lifetime left, the point where hs-dev's own band turns yellow. */
  soon: boolean;
}

/** The caches that are still live, by agent id. */
export function liveCaches(expiries: Iterable<readonly [string, CacheExpiry]>, now: number): Map<string, CacheLeft> {
  const live = new Map<string, CacheLeft>();
  for (const [id, expiry] of expiries) {
    const left = expiry.expiresAt - now;
    if (left > 0) live.set(id, { ...expiry, text: `${Math.ceil(left / 60_000)}m`, soon: left < expiry.ttlMs * 0.2 });
  }
  return live;
}

export const nextCacheSort = (sort: CacheSort): CacheSort => (sort === null ? "low" : sort === "low" ? "high" : null);

/**
 * Items with a live cache first, by time left. The others keep their order after them in both
 * directions, because an expired or unknown cache is neither the least nor the most.
 */
export function splitByCache<Item>(
  items: readonly Item[],
  sort: CacheSort,
  cacheOf: (item: Item) => CacheLeft | undefined,
): { cached: Item[]; rest: Item[] } {
  if (sort === null) return { cached: [], rest: [...items] };
  const direction = sort === "low" ? 1 : -1;
  const cached = items.flatMap((item) => {
    const cache = cacheOf(item);
    return cache ? [{ item, at: cache.expiresAt }] : [];
  });
  return {
    cached: cached.sort((a, b) => direction * (a.at - b.at)).map(({ item }) => item),
    rest: items.filter((item) => !cacheOf(item)),
  };
}
