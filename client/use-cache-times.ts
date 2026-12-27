import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState } from "react";
import { cacheSubscription, type CacheEntry } from "../shared/cache";
import { liveCaches, type CacheLeft } from "./cache-model";
import { shared } from "./shared-state";
import { useNow } from "./use-now";

/**
 * One host's cache times. A plugin can only ask its own host, so every host's copy of the plugin adds
 * a source and the screen, which runs in one copy, reads them all.
 */
export interface CacheSource {
  available: boolean;
  /** The host has answered since the source was started. Missing in copies older than 1.12. */
  ready?: boolean;
  /** The name is shared with 1.11, whose entries have no size. */
  expiries: ReadonlyMap<string, CacheEntry>;
  start(): void;
  stop(): void;
}

const { sources, listeners } = shared.cache;
const notify = () => listeners.forEach((listener) => listener());

/** Offers this copy's host to the screens. It is read only while one of them is open. */
export function addCacheSource(client: PluginClientContext): () => void {
  let handle: ReturnType<typeof client.subscribe> | null = null;
  const source: CacheSource = {
    available: false,
    ready: false,
    expiries: new Map(),
    start() {
      if (handle) return;
      const opened = client.subscribe(
        cacheSubscription,
        {},
        ({ available, agents }) => {
          const now = Date.now();
          source.available = available;
          source.ready = true;
          source.expiries = new Map(agents.map(({ id, leftMs, ttlMs, tokens }) => [id, { expiresAt: now + leftMs, ttlMs, tokens }]));
          notify();
        },
        // Lets the next screen that opens subscribe again.
        { onClosed: () => { if (handle === opened) handle = null; } },
      );
      handle = opened;
      opened.ready.catch(() => {
        if (handle === opened) handle = null;
      });
    },
    stop() {
      const opened = handle;
      handle = null;
      source.ready = false;
      void opened?.release().catch(() => {});
    },
  };
  sources.add(source);
  // A host that connects while a screen is open.
  if (listeners.size > 0) source.start();
  return () => {
    sources.delete(source);
    source.stop();
    notify();
  };
}

export interface CacheTimes {
  /** Some connected host reports cache times. */
  available: boolean;
  /** Every connected host has answered. */
  ready: boolean;
  /** Live caches by agent id, which is unique across hosts. */
  live: ReadonlyMap<string, CacheLeft>;
}

export function useCacheTimes(active: boolean): CacheTimes {
  const [version, setVersion] = useState(0);
  const now = useNow(active);
  useEffect(() => {
    if (!active) return;
    const listener = () => setVersion((value) => value + 1);
    listeners.add(listener);
    for (const source of sources) source.start();
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) for (const source of sources) source.stop();
    };
  }, [active]);
  return useMemo(
    () => ({
      available: [...sources].some((source) => source.available),
      ready: [...sources].every((source) => source.ready !== false),
      live: liveCaches([...sources].flatMap((source) => [...source.expiries]), Math.max(now, Date.now())),
    }),
    // `version` marks a new event; the times live in `sources`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, now],
  );
}
