import assert from "node:assert/strict";
import { test } from "node:test";
import { createSessionReader, type HostSessions } from "../client/session-reader.ts";

const sessions = (...ids: string[]) => ({ rows: ids.map((key) => ({ key })), truncated: false }) as unknown as HostSessions;
const keys = (reader: ReturnType<typeof createSessionReader>) => reader.get("h")?.rows.map((row) => row.key);

/** A reader whose reads are answered in order. */
function scripted(...answers: (() => HostSessions | Promise<HostSessions>)[]) {
  return createSessionReader(async () => answers.shift()!(), 1);
}
const lost = () => { throw new Error("Paseo host is disconnected"); };

test("a failed read keeps the list and says why, and the next read clears the error", async () => {
  const reader = scripted(() => sessions("a"), lost, () => sessions("b"));
  await reader.read("h");
  await reader.read("h");
  assert.deepEqual(keys(reader), ["a"]);
  assert.match(reader.get("h")!.error!, /disconnected/);
  await reader.read("h");
  assert.deepEqual([keys(reader), reader.get("h")!.error, reader.get("h")!.loading], [["b"], null, false]);
});

test("an empty answer replaces a list only when a second read agrees", async () => {
  const blip = scripted(() => sessions("a"), () => sessions(), () => sessions("a", "b"));
  await blip.read("h");
  await blip.read("h");
  assert.deepEqual(keys(blip), ["a", "b"]);
  const emptied = scripted(() => sessions("a"), () => sessions(), () => sessions());
  await emptied.read("h");
  await emptied.read("h");
  assert.deepEqual(keys(emptied), []);
});

test("a read overtaken by a newer one changes nothing", async () => {
  let answerOld!: (value: HostSessions) => void;
  const reader = scripted(() => new Promise((resolve) => (answerOld = resolve)), () => sessions("new"));
  const old = reader.read("h");
  await reader.read("h");
  answerOld(sessions("old"));
  await old;
  assert.deepEqual([keys(reader), reader.get("h")!.loading], [["new"], false]);
});

test("a host that was never read is told apart from an empty one", async () => {
  const reader = scripted(() => sessions());
  assert.equal(reader.get("h"), undefined);
  await reader.read("h");
  assert.deepEqual(keys(reader), []);
});
