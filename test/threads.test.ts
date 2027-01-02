import assert from "node:assert/strict";
import { test } from "node:test";
import type { Note, Notes } from "../shared/notes.ts";
import { awaitsUser, buildThreads, intoColumns, matches, type BoardFilter, type Facts } from "../client/threads.ts";
import { toSessionRow } from "../client/timeline-model.ts";
import type { TodoItem, TodoSection } from "../client/todo-model.ts";

const AT = "2026-12-24T03:00:00.000Z";
const row = (id: string) =>
  toSessionRow("h", { id, title: id, provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {}, createdAt: AT, lastUserMessageAt: AT, pendingPermissions: [] }, { projectName: "app" });
const item = (id: string, note: Partial<Note> = {}): TodoItem => ({
  row: row(id),
  outdated: false,
  note: { name: id, section: "todo", state: "", action: "", todo: "", important: false, reply: "", target: "", same: "", after: [], at: AT, readAt: AT, ...note },
});
const mrs: Notes["mrs"] = {
  "app 1": { open: true, url: "https://x/app/-/merge_requests/1" },
  "app 2": { open: false, url: "https://x/app/-/merge_requests/2" },
  "app 3": { open: true, url: "https://github.com/x/app/pull/3" },
};
const after = (ref: string, blocks = true) => ({ after: [{ ref, label: `${ref} 뒤`, blocks }] });
function threads(sections: Partial<Record<TodoSection, TodoItem[]>>) {
  return buildThreads(new Map(Object.entries(sections) as [TodoSection, TodoItem[]][]), { git: {}, mrs }).map(({ key, section, members }) => [
    key, section, ...members.map((m) => `${m.item.row.agentId}:${m.role}`),
  ]);
}

test("sessions on one open change request are one thread, its own work first", () => {
  assert.deepEqual(
    threads({ reply: [item("b", { target: "app 1", same: "a" }), item("x")], self: [item("a", { target: "app 1" })], running: [item("r", { target: "app 1" })], close: [item("d", { target: "app 1" }), item("other")] }),
    [["mr:app 1", "self", "a:own", "r:running", "b:same", "d:done"], ["session:x", "reply", "x:own"]],
  );
});

test("a session that is blocked follows what blocks it, until that ends", () => {
  const board = (ref: string) => threads({ reply: [item("a", { target: "app 1" })], self: [item("next", after(ref))] });
  assert.deepEqual(board("app 1"), [["mr:app 1", "reply", "a:own", "next:next"]]);
  assert.deepEqual(board("a"), [["mr:app 1", "reply", "a:own", "next:next"]]);
  assert.deepEqual(board("app 2"), [["mr:app 1", "reply", "a:own"], ["session:next", "self", "next:own"]]);
  // Nobody here works on app 3, so the session waits on its own.
  assert.deepEqual(board("app 3"), [["mr:app 1", "reply", "a:own"], ["session:next", "waiting", "next:next"]]);
});

test("work that can start stays apart but lifts what holds up its rest", () => {
  assert.deepEqual(threads({ reply: [item("free", after("app 1", false)), item("a", { target: "app 1" })] }), [["mr:app 1", "reply", "a:own"], ["session:free", "reply", "free:own"]]);
});

test("a thread names the work elsewhere that waits for it, not its own", () => {
  const board = new Map<TodoSection, TodoItem[]>([["reply", [item("a", { target: "app 1" }), item("free", after("app 1", false)), item("next", after("a"))]]]);
  assert.deepEqual(buildThreads(board, { git: {}, mrs }).map(({ key, unlocks }) => [key, ...unlocks.map(({ item }) => item.row.agentId)]), [["mr:app 1", "free"], ["session:free"]]);
});

test("one session of a circle can always go on", () => {
  const roles = (items: TodoItem[]) => threads({ reply: items }).flatMap(([, , ...members]) => members).sort();
  assert.deepEqual(roles([item("a", after("b")), item("b", after("a"))]), ["a:own", "b:next"]);
  assert.deepEqual(roles([item("a", { same: "b" }), item("b", { same: "c" }), item("c", { same: "a" })]), ["a:own", "b:same", "c:same"]);
  assert.deepEqual(roles([item("a", { target: "app 1", ...after("app 1") })]), ["a:own"]);
  assert.deepEqual(roles([item("a", { target: "app 1", ...after("b") }), item("b", after("app 1"))]), ["a:own", "b:next"]);
});

test("an agent that waits for an approval stays urgent whatever its note says", () => {
  const stopped = item("p", { ...after("app 1"), same: "a" });
  stopped.row = { ...stopped.row, state: "waiting" };
  assert.deepEqual(threads({ now: [stopped], reply: [item("a", { target: "app 1" })] })[0]!.slice(1), ["now", "p:own", "a:own"]);
});

test("a thread awaits the user when any of its agents does, but not for an error", () => {
  const inState = (id: string, state: "waiting" | "error", note: Partial<Note> = {}) => ({ ...item(id, note), row: { ...row(id), state } });
  const board = new Map<TodoSection, TodoItem[]>([["now", [inState("p", "waiting", { target: "app 1" }), inState("e", "error"), item("cached")]], ["reply", [item("a", { target: "app 1" })]]]);
  assert.deepEqual(buildThreads(board, { git: {}, mrs }).map((thread) => [thread.key, thread.section, awaitsUser(thread)]), [["mr:app 1", "now", true], ["session:e", "now", false], ["session:cached", "now", false]]);
});

test("an old note keeps its change request but not what it says of others", () => {
  const old = { ...item("b", { target: "app 1", same: "a" }), outdated: true };
  assert.deepEqual(threads({ reply: [item("a", { target: "app 1" })], self: [old] }), [["mr:app 1", "reply", "a:own", "b:own"]]);
});

test("what waits for a session whose note is being rewritten still waits", () => {
  assert.deepEqual(threads({ unwritten: [item("a")], reply: [item("n", after("a"))] }), [["session:a", "waiting", "n:next"]]);
});

test("an urgent thread comes before one that holds up others", () => {
  assert.deepEqual(threads({ now: [item("hot")], reply: [item("a", { target: "app 1" })], self: [item("n", after("app 1"))] }).map(([key]) => key), ["session:hot", "mr:app 1"]);
});

test("a search needs every word, and filters add up", () => {
  const facts: Facts = { row: row("a"), words: ["Nx 캐시", "!234 rebase 필요", null], flags: new Set(["important"]) };
  const find = (filter: Partial<BoardFilter>) => matches(facts, { query: "", host: null, project: null, flags: [], ...filter });
  assert.deepEqual(
    [find({}), find({ query: "REBASE 234" }), find({ query: "234 merge" }), find({ flags: ["important"] }), find({ flags: ["important", "pinned"] }), find({ project: "web" }), find({ host: "h", project: "app" })],
    [true, true, false, true, false, false, true],
  );
});

test("cards fill the shorter column", () => {
  assert.deepEqual(intoColumns([3, 1, 1, 2, 1], 2, (n) => n), [[3, 1], [1, 1, 2]]);
  assert.deepEqual(intoColumns([], 2, () => 1), [[], []]);
});
