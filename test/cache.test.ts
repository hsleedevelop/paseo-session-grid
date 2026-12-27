import assert from "node:assert/strict";
import { test } from "node:test";
import { liveCaches, nextCacheSort, splitByCache, type CacheSort } from "../client/cache-model.ts";
import { cacheExpiry } from "../shared/cache.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-12-27T09:00:00Z");
const snapshot = (cache: object | null) => JSON.stringify({ v: 1, writtenAt: NOW, account: "CH", cache, compact: null });
const written = snapshot({ anchorAt: NOW - MINUTE, ttl: "1h", ttlMs: HOUR, warnMs: 10 * MINUTE });

test("the expiry is the last request plus the cache's lifetime", () => {
  assert.deepEqual(cacheExpiry(written, false, null), { expiresAt: NOW - MINUTE + HOUR, ttlMs: HOUR });
});

test("a snapshot without a cache, half written or of another version has no expiry", () => {
  for (const text of [snapshot(null), written.slice(0, 40), written.replace('"v":1', '"v":2')]) assert.equal(cacheExpiry(text, false, null), null);
});

test("a prompt after the last write makes the snapshot stale, but not while the turn runs", () => {
  const later = new Date(NOW + MINUTE).toISOString();
  assert.equal(cacheExpiry(written, false, later), null);
  assert.notEqual(cacheExpiry(written, true, later), null);
  assert.notEqual(cacheExpiry(written, false, new Date(NOW - MINUTE).toISOString()), null);
});

const live = liveCaches(
  [
    ["mid", { expiresAt: NOW + 30 * MINUTE, ttlMs: HOUR }],
    ["low", { expiresAt: NOW + 30_000, ttlMs: HOUR }],
    ["high", { expiresAt: NOW + 59 * MINUTE, ttlMs: HOUR }],
    ["gone", { expiresAt: NOW, ttlMs: HOUR }],
  ],
  NOW,
);

test("only live caches have a time, rounded up, and the last fifth is marked", () => {
  assert.deepEqual([...live].map(([id, { text, soon }]) => [id, text, soon]), [["mid", "30m", false], ["low", "1m", true], ["high", "59m", false]]);
});

test("sessions without a live cache come last in both directions, in their own order", () => {
  const order = (sort: CacheSort) => {
    const { cached, rest } = splitByCache(["gone", "mid", "none", "high", "low"], sort, (id) => live.get(id));
    return [...cached, ...rest];
  };
  assert.deepEqual(order("low"), ["low", "mid", "high", "gone", "none"]);
  assert.deepEqual(order("high"), ["high", "mid", "low", "gone", "none"]);
  assert.deepEqual(order(null), ["gone", "mid", "none", "high", "low"]);
});

test("the sort goes from least first to most first to off", () => {
  assert.deepEqual([nextCacheSort(null), nextCacheSort("low"), nextCacheSort("high")], ["low", "high", null]);
});
