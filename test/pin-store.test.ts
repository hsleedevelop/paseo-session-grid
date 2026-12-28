import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createPinStore } from "../server/pin-store.ts";

async function pinFile(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "pins-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "data", "pins.json");
}

test("a pin reaches every watcher and survives a restart", async (t) => {
  const file = await pinFile(t);
  const store = createPinStore(file);
  const seen: string[][] = [[], []];
  const stops = seen.map((_, device) => store.watch((pins) => (seen[device] = pins.map(({ id }) => id))));
  await store.set("a", true, 1);
  await store.set("terminal/b", true, 2);
  assert.deepEqual(seen, [["a", "terminal/b"], ["a", "terminal/b"]]);
  stops[1]!();
  await store.set("a", false, 3);
  assert.deepEqual(seen, [["terminal/b"], ["a", "terminal/b"]]);
  assert.deepEqual(await createPinStore(file).read(), [{ id: "terminal/b", at: 2 }]);
});

test("changes made at once are all kept", async (t) => {
  const file = await pinFile(t);
  const store = createPinStore(file);
  await Promise.all(["a", "b", "c"].map((id, index) => store.set(id, true, index)));
  assert.equal((await createPinStore(file).read()).length, 3);
});

test("an import keeps the pins the host has", async (t) => {
  const store = createPinStore(await pinFile(t));
  await store.set("a", true, 100);
  await store.add([{ id: "a", at: 0 }, { id: "b", at: -1 }]);
  assert.deepEqual(await store.read(), [{ id: "a", at: 100 }, { id: "b", at: -1 }]);
});

test("a broken file is not replaced", async (t) => {
  const file = await pinFile(t);
  await createPinStore(file).set("a", true, 1);
  await writeFile(file, "{broken");
  const store = createPinStore(file);
  await assert.rejects(store.set("b", true, 2));
  assert.equal(await readFile(file, "utf8"), "{broken");
  // Works again once the file does.
  await writeFile(file, '{"a":1}');
  await store.set("b", true, 2);
  assert.equal((await store.read()).length, 2);
});
