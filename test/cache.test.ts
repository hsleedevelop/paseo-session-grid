import assert from "node:assert/strict";
import { test } from "node:test";
import { liveCaches, nextCacheSort, nextExpiring, splitByCache, type CacheSort } from "../client/cache-model.ts";
import { cachedTokens, cacheExpiry, requestOf } from "../shared/cache.ts";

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
    ["mid", { expiresAt: NOW + 30 * MINUTE, ttlMs: HOUR, tokens: 380_000 }],
    ["low", { expiresAt: NOW + 30_000, ttlMs: HOUR, tokens: 20_400 }],
    ["soon", { expiresAt: NOW + 7 * MINUTE, ttlMs: HOUR, tokens: 1_040_000 }],
    ["high", { expiresAt: NOW + 59 * MINUTE, ttlMs: HOUR, tokens: null }],
    ["gone", { expiresAt: NOW, ttlMs: HOUR, tokens: 900_000 }],
  ],
  NOW,
);

test("only live caches have a time, rounded up, with their size, and the last fifth is marked", () => {
  assert.deepEqual([...live].map(([id, { text, soon }]) => [id, text, soon]), [
    ["mid", "30m · 380K", false],
    ["low", "1m · 21K", true],
    ["soon", "7m · 1.0M", true],
    ["high", "59m", false],
  ]);
});

test("sessions without a live cache come last in every order, in their own order", () => {
  const order = (sort: CacheSort) => {
    const { cached, rest } = splitByCache(["gone", "mid", "none", "high", "low", "soon"], sort, (id) => live.get(id));
    return [...cached, ...rest];
  };
  assert.deepEqual(order("low"), ["low", "soon", "mid", "high", "gone", "none"]);
  assert.deepEqual(order("high"), ["high", "mid", "soon", "low", "gone", "none"]);
  // About to expire first, then the rest; the largest first in both, an unknown size last.
  assert.deepEqual(order("loss"), ["soon", "low", "mid", "high", "gone", "none"]);
  assert.deepEqual(order(null), ["gone", "mid", "none", "high", "low", "soon"]);
});

test("the sort goes from least first to most first to most to lose to off", () => {
  assert.deepEqual([nextCacheSort(null), nextCacheSort("low"), nextCacheSort("high"), nextCacheSort("loss")], ["low", "high", "loss", null]);
});

const reply = (tokens: number, extra: object = {}) =>
  JSON.stringify({ type: "assistant", message: { model: "claude-opus-5-6", usage: { input_tokens: 4, cache_read_input_tokens: tokens, cache_creation_input_tokens: 1000, output_tokens: 9 } }, ...extra });
const synthetic = JSON.stringify({ type: "assistant", message: { model: "<synthetic>", usage: { input_tokens: 0 } } });
const user = JSON.stringify({ type: "user", message: { content: "compact_boundary" } });

test("the cached size is that of the session's own last request", () => {
  assert.equal(cachedTokens([reply(1), reply(200_000), reply(7, { isSidechain: true }), synthetic, user, ""].join("\n")), 201_004);
  assert.equal(cachedTokens([reply(5).slice(30), reply(50_000)].join("\n")), 51_004);
});

test("a reply that ran the model twice, as the advisor makes it, left only its last prompt in the cache", () => {
  const run = (read: number, written: number, type = "message") => ({ type, input_tokens: 2, cache_read_input_tokens: read, cache_creation_input_tokens: written });
  // The figures at the top are the sum of both runs; the advisor's own prompt is not in them.
  const usage = { input_tokens: 4, cache_read_input_tokens: 378_927, cache_creation_input_tokens: 43_032, iterations: [run(168_664, 41_599), run(0, 0, "advisor_message"), run(210_263, 1_433)] };
  assert.equal(cachedTokens(JSON.stringify({ type: "assistant", message: { model: "claude-opus-5-6", usage } })), 211_698);
  assert.equal(requestOf({ type: "assistant", message: { usage } })?.read, 168_664);
});

test("the size is unknown after a compaction and without a request", () => {
  assert.equal(cachedTokens([reply(200_000), JSON.stringify({ type: "system", subtype: "compact_boundary" }), user].join("\n")), null);
  assert.equal(cachedTokens([reply(9).slice(30), user].join("\n")), null);
});

test("next expiring goes from the soonest on, wraps, and starts over after a prompt", () => {
  const queue = [{ key: "c", expiresAt: 30 }, { key: "a", expiresAt: 10 }, { key: "b", expiresAt: 20 }];
  const next = (key: string, expiresAt: number, sessions = queue) => nextExpiring(sessions, { key, expiresAt })?.key;
  assert.equal(nextExpiring(queue, null)?.key, "a");
  assert.deepEqual([next("a", 9), next("b", 20), next("c", 30)], ["b", "c", "a"]);
  // Expired or closed since: on from its place.
  assert.equal(next("gone", 15), "b");
  // `a` was prompted, so its cache is the freshest now.
  assert.equal(next("a", 10, [{ key: "a", expiresAt: 70 }, { key: "b", expiresAt: 20 }, { key: "c", expiresAt: 30 }]), "b");
  assert.equal(nextExpiring([], { key: "a", expiresAt: 10 }), null);
});
