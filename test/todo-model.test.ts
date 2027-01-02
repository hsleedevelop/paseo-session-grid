import assert from "node:assert/strict";
import { test } from "node:test";
import type { CacheLeft } from "../client/cache-model.ts";
import type { Note } from "../shared/notes.ts";
import { toSessionRow, type ListedSession } from "../client/timeline-model.ts";
import { cleanupEnded, foldersInUse, promptedText, shortTime, textParts, titleBeside, todoBoard } from "../client/todo-model.ts";

const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const AT = "2026-12-24T03:00:00.000Z";

function row(id: string, extra: Partial<ListedSession> = {}) {
  const agent: ListedSession = {
    id, title: id, provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {},
    createdAt: AT, lastUserMessageAt: AT, pendingPermissions: [], ...extra,
  };
  return toSessionRow("h", agent, { projectName: "app" });
}
const note = (section: Note["section"], extra: Partial<Note> = {}): Note => ({
  name: "n", section, state: "s", action: "a", todo: "t", important: false, reply: "r", target: "", same: "", after: [], at: AT, readAt: "2026-12-24T04:00:00.000Z", ...extra,
});
const unread = (since: string) => ({ requiresAttention: true, attentionReason: "finished", attentionTimestamp: since });

function board(rows: ReturnType<typeof row>[], notes: Record<string, Note> = {}, hidden: string[] = [], pinned: string[] = [], caches: Record<string, CacheLeft> = {}) {
  const sections = todoBoard(rows, { notes, hidden }, ({ agentId }) => pinned.includes(agentId), ({ agentId }) => caches[agentId], NOW);
  return Object.fromEntries([...sections].map(([name, items]) => [name, items.map(({ row, outdated }) => row.agentId + (outdated ? " outdated" : ""))]));
}

test("a note decides the section while the session has not gone on", () => {
  assert.deepEqual(
    board([row("a"), row("b"), row("c"), row("d")], { a: note("todo"), b: note("waiting"), c: note("close") }),
    { reply: ["a"], waiting: ["b"], close: ["c"], unwritten: ["d"] },
  );
});

test("a later prompt or a later end of a turn makes the note old", () => {
  const notes = { prompted: note("close", { at: "2026-12-24T01:00:00.000Z" }), ended: note("close"), read: note("close") };
  assert.deepEqual(
    board([row("prompted"), row("ended", unread("2026-12-24T05:00:00.000Z")), row("read", unread("2026-12-24T03:30:00.000Z"))], notes),
    { unwritten: ["prompted outdated"], self: ["ended outdated"], close: ["read"] },
  );
});

test("a running session leaves the to-dos", () => {
  assert.deepEqual(board([row("a", { status: "running" })], { a: note("todo") }), { running: ["a outdated"] });
});

test("hidden sessions, subagents and background ones show only while they need the user", () => {
  const sub = { labels: { "paseo.parent-agent-id": "p" } };
  const waiting = { pendingPermissions: [{}] };
  assert.deepEqual(
    board([row("hidden"), row("sub", sub), row("back", { background: true }), row("hidden2", waiting), row("sub2", { ...sub, status: "error", requiresAttention: true, attentionTimestamp: AT })], {}, ["hidden", "hidden2"]),
    { now: ["hidden2", "sub2"] },
  );
});

test("a to-do the user has seen is stuck after two days, unless it is pinned", () => {
  const at = "2026-12-21T03:00:00.000Z";
  const used = { lastUserMessageAt: at };
  const notes = Object.fromEntries(["a", "pin", "new", "gone"].map((id) => [id, note("todo", { at })]));
  notes.close = note("close", { at });
  assert.deepEqual(
    board([row("a", used), row("pin", used), row("new", { ...used, ...unread("2026-12-21T04:00:00.000Z") }), row("close", used), row("gone", { ...used, archivedAt: AT })], notes, [], ["pin"]),
    { stuck: ["a"], reply: ["pin", "new"], close: ["close"] },
  );
});

test("without an answer to suggest the user acts first, and a live cache makes a to-do urgent but not a finished session", () => {
  const cache: CacheLeft = { expiresAt: NOW + 1, ttlMs: 1, tokens: 1, soon: false, text: "" };
  const notes = { self: note("todo", { reply: "" }), hot: note("todo", { reply: "" }), done: note("close") };
  assert.deepEqual(board([row("self"), row("hot"), row("done")], notes, [], [], { hot: cache, done: cache }), { self: ["self"], now: ["hot"], close: ["done"] });
});

test("what blocks an agent comes first, then pinned sessions, then the latest", () => {
  const later = "2026-12-24T09:00:00.000Z";
  const rows = [row("a"), row("late", { lastUserMessageAt: later }), row("pin"), row("error", { status: "error", requiresAttention: true, attentionTimestamp: AT }), row("wait", { pendingPermissions: [{}] })];
  const notes = { a: note("todo"), late: note("todo", { at: later }), pin: note("todo") };
  assert.deepEqual(board(rows, notes, [], ["pin"]), { now: ["wait", "error"], reply: ["pin", "late", "a"] });
});

test("live caches come next by what they would lose, then important notes, then pins", () => {
  const cache = (tokens: number, soon: boolean): CacheLeft => ({ expiresAt: NOW + 1, ttlMs: 1, tokens, soon, text: "" });
  const rows = ["old", "pin", "important", "big", "small", "soon"].map((id) => row(id)).concat(row("wait", { pendingPermissions: [{}] }));
  const notes = Object.fromEntries(rows.map(({ agentId }) => [agentId, note("todo", { important: agentId === "important" })]));
  const { now, reply } = board(rows, notes, [], ["pin"], { big: cache(500_000, false), small: cache(1_000, false), soon: cache(100_000, true) });
  assert.deepEqual([now, reply], [["wait", "soon", "big", "small"], ["important", "pin", "old"]]);
});

test("an error the user has opened follows its note", () => {
  assert.deepEqual(board([row("a", { status: "error" }), row("b", { status: "error" })], { a: note("close") }, []), { close: ["a"], unwritten: ["b"] });
});

test("a folder stays in use while a session that is not finished works in it", () => {
  const git = Object.fromEntries(["done", "busy", "alone", "child"].map((id) => [id, {
    isGit: true as const, cwd: id === "alone" || id === "child" ? "/b" : "/a", worktree: true, branch: "b", dirty: false, remote: "r", ahead: 0, unpushed: 0, behind: 0, prKnown: true, pr: null,
  }]));
  const rows = [row("done"), row("busy", { status: "running" }), row("alone"), row("child", { labels: { "paseo.parent-agent-id": "alone" } })];
  const finished = [rows[0]!, rows[2]!].map((r) => ({ row: r, note: null, outdated: false }));
  const inUse = foldersInUse(rows, finished, git);
  assert.deepEqual(rows.map(inUse), [true, true, false, false]);
});

test("only web links in a note become links", () => {
  assert.deepEqual(textParts("[!1](https://x.y/1) 병합, [z](javascript:1)"), [
    { text: "!1", url: "https://x.y/1" },
    { text: " 병합, [z](javascript:1)", url: null },
  ]);
});

test("the time since a prompt is in minutes, then hours", () => {
  const ago = (minutes: number) => promptedText(new Date(NOW - minutes * 60_000).toISOString(), NOW);
  assert.deepEqual([0, 12, 60, 135].map(ago), ["방금 지시", "12분 전 지시", "1시간 전 지시", "2시간 15분 전 지시"]);
});

test("a time has its date unless it is today", () => {
  const now = new Date(2027, 0, 2, 0, 30).getTime();
  const at = (...time: [number, number, number, number, number]) => shortTime(new Date(...time).toISOString(), now);
  assert.equal(at(2027, 0, 2, 0, 5), "00:05");
  // Half an hour earlier, but yesterday.
  assert.equal(at(2027, 0, 1, 23, 59), "1/1 23:59");
  assert.equal(at(2026, 11, 31, 9, 7), "12/31 09:07");
});

test("a session's own title shows only when its note calls it something else", () => {
  const beside = (title: string | null, name?: string) => titleBeside({ row: row("a", { title }), note: name === undefined ? null : note("todo", { name }) });
  assert.equal(beside("Failed to fetch", "Job Radar"), "Failed to fetch");
  for (const [title, name] of [["Same", "Same "], ["Alone", undefined], ["Alone", ""], [null, "Job Radar"], [" ", "Job Radar"]] as const) assert.equal(beside(title, name), null);
});

test("the closed sessions left out otherwise can be added", () => {
  const rows = [row("open"), row("hidden"), row("sub", { labels: { "paseo.parent-agent-id": "x" } }), row("idle", { status: "idle" }), row("background", { background: true })];
  const ids = (allClosed?: boolean) =>
    [...todoBoard(rows, { notes: {}, hidden: ["hidden", "idle"] }, () => false, () => undefined, NOW, allClosed).values()].flat().map(({ row }) => row.agentId).sort();
  assert.deepEqual(ids(), ["open"]);
  assert.deepEqual(ids(true), ["hidden", "open", "sub"]);
});

test("a cleanup ends with the turn that answers it, or after an hour", () => {
  const before = row("closer").at;
  const later = { lastUserMessageAt: "2026-12-24T09:00:00.000Z" };
  const ended = (closer: ReturnType<typeof row> | undefined, closerAt: string | null = before, now = NOW) => cleanupEnded({ closer: "h/closer", closerAt, sentAt: NOW }, closer, now);
  // Not started yet, at work, gone from the list, and never listed.
  for (const closer of [row("closer"), row("closer", { ...later, status: "running" }), undefined]) assert.equal(ended(closer), false);
  assert.equal(ended(row("closer", later), null), false);
  for (const extra of [{}, { status: "error" }, { pendingPermissions: [{}] }]) assert.equal(ended(row("closer", { ...later, ...extra })), true);
  assert.equal(ended(undefined, before, NOW + 3_600_000), true);
});
