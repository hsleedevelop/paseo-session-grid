import assert from "node:assert/strict";
import { test } from "node:test";
import { createMissReader } from "../server/cache-misses.ts";

const START = Date.parse("2026-12-27T00:00:00Z");
let requests = 0;
/** A request `minute` minutes in that read `read` cached tokens and wrote `written` more. */
const request = (minute: number, read: number, written: number, { model = "opus", ttl = "1h", id = `r${requests++}`, ...extra } = {}) =>
  JSON.stringify({
    type: "assistant",
    timestamp: new Date(START + minute * 60_000).toISOString(),
    requestId: id,
    message: { model, usage: { input_tokens: 0, cache_read_input_tokens: read, cache_creation_input_tokens: written, cache_creation: { [`ephemeral_${ttl}_input_tokens`]: written } } },
    ...extra,
  });
const missesOf = (...lines: string[]) => {
  const reader = createMissReader();
  for (const line of lines) reader.line(line);
  return reader.misses.map(({ tokens, idleMs, expired }) => [tokens, idleMs / 60_000, expired]);
};

test("a prompt after the cache expired misses what was cached", () => {
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(50, 100_000, 5_000), request(180, 15_000, 95_000)), [[90_000, 130, true]]);
});

test("a cache that is still read back is no miss, however late", () => {
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(75, 100_000, 1_000)), []);
});

test("a cache gone before its time is marked apart, by the lifetime it was written with", () => {
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(10, 0, 100_000)), [[100_000, 10, false]]);
  assert.deepEqual(missesOf(request(0, 0, 100_000, { ttl: "5m" }), request(10, 0, 100_000)), [[100_000, 10, true]]);
  // Only reading keeps the lifetime.
  assert.deepEqual(missesOf(request(0, 0, 100_000, { ttl: "5m" }), request(1, 100_000, 0), request(9, 0, 100_000)), [[100_000, 8, true]]);
});

test("a compaction and a change of model miss nothing", () => {
  const compacted = JSON.stringify({ type: "system", subtype: "compact_boundary" });
  assert.deepEqual(missesOf(request(0, 0, 100_000), compacted, request(180, 0, 20_000)), []);
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(180, 0, 100_000, { model: "sonnet" })), []);
});

test("repeated lines of a reply, subagents and quoted text do not count", () => {
  const quoted = JSON.stringify({ type: "user", message: { content: 'the "usage" of "subtype":"compact_boundary"' } });
  assert.deepEqual(
    missesOf(request(0, 0, 100_000, { id: "a" }), quoted, "{torn \"usage\"", request(120, 0, 9, { isSidechain: true } as object), request(180, 0, 100_000, { id: "b" }), request(181, 0, 100_000, { id: "b" })),
    [[100_000, 180, true]],
  );
});
