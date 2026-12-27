import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMissIndex, createMissReader } from "../server/cache-misses.ts";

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
  return reader.misses.map(({ tokens, idleMs }) => [tokens, idleMs / 60_000]);
};

test("a prompt after the cache expired misses what was cached", () => {
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(50, 100_000, 5_000), request(180, 15_000, 95_000)), [[90_000, 130]]);
});

test("a cache that is still read back is no miss, however late", () => {
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(75, 100_000, 1_000)), []);
});

test("a cache gone before its time is no miss, by the lifetime it was written with", () => {
  assert.deepEqual(missesOf(request(0, 0, 100_000), request(10, 0, 100_000)), []);
  assert.deepEqual(missesOf(request(0, 0, 100_000, { ttl: "5m" }), request(10, 0, 100_000)), [[100_000, 10]]);
  // Only reading keeps the lifetime.
  assert.deepEqual(missesOf(request(0, 0, 100_000, { ttl: "5m" }), request(1, 100_000, 0), request(9, 0, 100_000)), [[100_000, 8]]);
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
    [[100_000, 180]],
  );
});

test("readings of 1.13.0 are read again, and kept without the early ones when the transcript is gone", async () => {
  const home = await mkdtemp(join(tmpdir(), "misses-"));
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = home;
  try {
    const file = join(home, "cache-misses.json");
    const lines = [request(0, 0, 100_000), request(180, 0, 100_000)].join("\n");
    await mkdir(join(home, "projects", "-gone-dir"), { recursive: true });
    await writeFile(join(home, "projects", "-gone-dir", "s1.jsonl"), lines);
    const old = [
      { at: "2026-12-01T00:00:00Z", tokens: 7, idleMs: 9, expired: true },
      { at: "2026-12-02T00:00:00Z", tokens: 8, idleMs: 9, expired: false },
    ];
    await writeFile(file, JSON.stringify({ "a/s1": { size: lines.length, misses: old }, "b/s2": { size: 5, misses: old } }));
    const session = (id: string, sessionId: string) => ({ id, provider: "claude", cwd: "/gone/dir", persistence: { sessionId } });
    const sessions = [session("a", "s1"), session("b", "s2")];
    const index = createMissIndex(file);
    await index.sync(sessions);
    while (index.unread() > 0) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual([...index.all()].map(({ agentId, miss }) => [agentId, miss.tokens]), [["a", 100_000], ["b", 7]]);
    // Settled: the next opening has nothing left to read.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(JSON.parse(await readFile(file, "utf8")).version, 2);
    const next = createMissIndex(file);
    await next.sync(sessions);
    assert.equal(next.unread(), 0);
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
    await rm(home, { recursive: true, force: true });
  }
});
