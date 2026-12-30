import assert from "node:assert/strict";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { watchNotes, type NotesEvent } from "../server/note-store.ts";

const file = (name: string) => JSON.stringify({
  updatedAt: "2026-12-24T03:00:00.000Z",
  hidden: [],
  notes: { a: { name, section: "todo", state: "", todo: "", reply: "", at: "", readAt: "" } },
});

test("every replaced file reaches the watcher, and an unreadable one is reported", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "notes-"));
  const path = join(dir, "notes.json");
  const events: NotesEvent[] = [];
  const stop = watchNotes(path, (event) => events.push(event), 5);
  t.after(() => (stop(), rm(dir, { recursive: true, force: true })));
  const next = async (count: number) => {
    for (let i = 0; i < 400 && events.length < count; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(events.length, count);
    return events[count - 1]!;
  };
  const replace = async (text: string) => {
    await writeFile(`${path}.tmp`, text);
    await rename(`${path}.tmp`, path);
  };
  assert.deepEqual(await next(1), { file: null, error: null });
  await replace(file("one"));
  assert.equal((await next(2)).file?.notes.a?.name, "one");
  await replace(file("two"));
  assert.equal((await next(3)).file?.notes.a?.name, "two");
  const mixed = JSON.parse(file("three"));
  mixed.notes.b = { name: "no section" };
  mixed.git = { a: { isGit: false, missing: false }, b: { isGit: true, ahead: null } };
  mixed.mrs = { "app 1": { open: true, url: "u" }, "app 2": { open: false, url: null } };
  await replace(JSON.stringify(mixed));
  const { file: kept } = await next(4);
  assert.deepEqual([Object.keys(kept!.notes), Object.keys(kept!.git), Object.keys(kept!.mrs)], [["a"], ["a"], ["app 1"]]);
  await replace("{");
  const broken = await next(5);
  assert.equal(broken.file, null);
  assert.notEqual(broken.error, null);
});
