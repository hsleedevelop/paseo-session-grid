import assert from "node:assert/strict";
import { test } from "node:test";
import { isNoted, projectFinder, projectSnapshot, repoOf } from "../client/panorama-model.ts";
import { toSessionRow, type SessionRow } from "../client/timeline-model.ts";
import type { TodoItem, TodoSection } from "../client/todo-model.ts";
import type { GitState, Note, Notes } from "../shared/notes.ts";

const AT = "2027-01-01T03:00:00.000Z";
const row = (id: string, project = "app", change: Partial<SessionRow> = {}): SessionRow => ({
  ...toSessionRow("h", { id, title: id, provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {}, createdAt: AT, lastUserMessageAt: AT, pendingPermissions: [] }, { projectName: project }),
  ...change,
});
const note = (change: Partial<Note> = {}): Note => ({ name: "", section: "todo", state: "", action: "", todo: "", important: false, reply: "", target: "", same: "", after: [], at: AT, readAt: AT, ...change });
const item = (id: string, change: Partial<Note> = {}, rowChange: Partial<SessionRow> = {}): TodoItem => ({ row: row(id, "app", rowChange), note: note({ name: id, action: `do ${id}`, ...change }), outdated: false });

const REPO = "https://git.x/team/app";
const mrs: Notes["mrs"] = {
  "app 1": { open: true, url: `${REPO}/-/merge_requests/1` },
  "app 2": { open: true, url: `${REPO}/-/merge_requests/2` },
  "lost 9": { open: true, url: "https://git.x/team/lost/-/merge_requests/9" },
};
const folder = (remote: string | null, pr: { number: number; conflict: boolean } | null = null): GitState => ({
  isGit: true, cwd: "/w", worktree: true, branch: "b", dirty: false, remote, ahead: 0, unpushed: 0, behind: 0, prKnown: true,
  pr: pr && { forge: "gitlab", url: `http://git.x/team/app/-/merge_requests/${pr.number}`, title: `Request ${pr.number}`, state: "open", draft: false, threads: false, ...pr },
});
const gone: GitState = { isGit: false, missing: true };

const snapshot = (sections: Partial<Record<TodoSection, TodoItem[]>>, git: Notes["git"] = {}, belongs: (row: SessionRow) => boolean = () => true) =>
  projectSnapshot(new Map(Object.entries(sections) as [TodoSection, TodoItem[]][]), { git, mrs }, belongs);
/** `>` marks a step that follows from the one before it. */
const lanes = (...args: Parameters<typeof snapshot>) => snapshot(...args).lanes.map(({ name, steps }) => [name, ...steps.map(({ state, title, follows }) => `${follows ? "> " : ""}${state}:${title}`)]);

test("a repository is the same by any address, also from a change request in it", () => {
  const all = [`${REPO}.git`, `${REPO}/`, "git@git.x:team/App.git", "ssh://git@git.x/team/app.git", "ssh://git@git.x:2222/team/app.git", "https://me:token@git.x:8443/team/app.git", `${REPO}/-/merge_requests/12`, "http://git.x/team/app/pull/3/files"];
  assert.deepEqual(new Set(all.map(repoOf)), new Set(["git.x/team/app"]));
  assert.notEqual(repoOf(REPO), repoOf(`${REPO}-tools`));
});

test("a session belongs to the repository it works on, then its folder's, then its project's name", () => {
  const rows = [row("plain"), row("renamed", "app-copy"), row("gone"), row("elsewhere", "tools"), row("tool", "tools"), row("lost", "tools"), row("lostName", "other")];
  const git = { plain: folder(`${REPO}.git`), renamed: folder("git@git.x:team/app.git"), gone, elsewhere: folder("https://git.x/team/tools"), tool: folder("https://git.x/team/tools"), lost: folder("https://git.x/team/tools"), lostName: gone };
  const notes = { elsewhere: note({ target: "app 1" }), lost: note({ target: "lost 9" }), lostName: note({ target: "app 2" }) };
  const find = projectFinder(rows, { notes, git, mrs });
  const of = (project: string) => rows.filter(find(project)).map(({ agentId }) => agentId);
  assert.deepEqual(of("app"), ["plain", "renamed", "gone", "elsewhere", "lostName"]);
  // Two names of one repository show the same work, but the session without one stays with its own name.
  assert.deepEqual(of("app-copy"), ["plain", "renamed", "elsewhere", "lostName"]);
  assert.deepEqual(of("tools"), ["tool", "lost"]);
  assert.deepEqual(of("other"), []);
});

test("only a session the dashboard lists gives its project a Panorama", () => {
  const notes = { a: note(), sub: note(), old: note(), hidden: note() };
  const noted = [row("a"), row("none"), row("sub", "app", { sub: true }), row("old", "app", { state: "archived" }), row("hidden")].filter((one) => isNoted(one, { notes, hidden: ["hidden"] }));
  assert.deepEqual(noted.map(({ agentId }) => agentId), ["a"]);
});

test("what follows comes after the work it waits for", () => {
  const after = (label: string, blocks: boolean, ref = "app 1") => ({ after: [{ ref, label, blocks }] });
  assert.deepEqual(
    lanes({ reply: [item("lead", { target: "app 1" })], self: [item("next", after("once merged", true))], close: [item("made", { target: "app 1" })] }),
    [["lead", "done:made", "mine:do lead", "> later:do next"]],
  );
  // Nobody here works on !2, so what it holds up shows as the session's own next step.
  assert.deepEqual(lanes({ self: [item("free", after("rebase after !2", false, "app 2"))] }), [["free", "mine:do free", "> later:rebase after !2"]]);
  assert.deepEqual(snapshot({ self: [item("lead", { target: "app 1" }), item("next", after("once merged", true))] }).lanes[0]!.steps[1]!.detail, "once merged");
});

test("work for another project's session shows what it unlocks there", () => {
  const board = { reply: [item("lead", { target: "app 1" }), item("other", { after: [{ ref: "app 1", label: "release", blocks: false }] })] };
  assert.deepEqual(lanes(board, {}, ({ agentId }) => agentId === "lead"), [["lead", "mine:do lead", "> later:release"]]);
});

test("a conflict counts only from a folder on the thread's own change request", () => {
  const board = { reply: [item("a", { target: "app 1" })], self: [item("b", { target: "app 2" })] };
  const git = { a: folder(REPO, { number: 1, conflict: true }), b: folder(REPO, { number: 1, conflict: true }) };
  assert.deepEqual(lanes(board, git), [["Request 1", "conflict:do a"], ["b", "mine:do b"]]);
  // One request has one conflict, and the other session keeps its own state.
  const two = { reply: [item("a", { target: "app 1" })], waiting: [item("c", { target: "app 1" })] };
  assert.deepEqual(lanes(two, git), [["Request 1", "conflict:do a", "waiting:do c"]]);
});

test("an arrow comes only from what a session waits for", () => {
  const blocked = (ref: string) => ({ after: [{ ref, label: `after ${ref}`, blocks: true }] });
  const lead = item("a", { target: "app 1" });
  // Both wait for the request, not for each other.
  assert.deepEqual(lanes({ reply: [lead], self: [item("b", blocked("app 1")), item("c", blocked("app 1"))] }), [["a", "mine:do a", "> later:do b", "later:do c"]]);
  assert.deepEqual(lanes({ reply: [item("a")], self: [item("c", blocked("b")), item("b", blocked("a"))] }), [["a", "mine:do a", "> later:do b", "> later:do c"]]);
  // It is on the same request but waits for another one.
  assert.deepEqual(lanes({ reply: [lead], self: [item("b", { target: "app 1", ...blocked("app 2") })] }), [["a", "mine:do a", "waiting:do b"]]);
  assert.deepEqual(lanes({ self: [item("b", blocked("app 2"))] }), [["b", "waiting:do b"]]);
});

test("a running session keeps the change request it works on", () => {
  const [lane] = snapshot({ running: [item("r", { target: "app 1" }, { state: "running" })] }, { r: folder(REPO, { number: 1, conflict: false }) }).lanes;
  assert.deepEqual([lane!.mr?.label, lane!.name], ["!1", "Request 1"]);
});

test("an error the user has opened goes by its note", () => {
  assert.deepEqual(lanes({ waiting: [item("a", {}, { state: "error" })] }), [["a", "waiting:do a"]]);
});

test("an agent that waits for the user comes before a conflict", () => {
  const board = { now: [item("a", { target: "app 1" }, { state: "waiting" }), item("b", { target: "app 2" }, { state: "error" })] };
  const git = { a: folder(REPO, { number: 1, conflict: true }) };
  assert.deepEqual(snapshot(board, git).lanes.map(({ steps }) => steps[0]!.state), ["approval", "error"]);
});

test("lanes follow the dashboard: approvals, running, then what is left", () => {
  const board = {
    stuck: [item("old")], waiting: [item("wait")], self: [item("self")], reply: [item("reply")],
    now: [item("cached"), item("ask", {}, { state: "waiting" })], running: [item("run", {}, { state: "running" })],
    close: [item("made")], unwritten: [item("fresh")],
  };
  const all = snapshot(board);
  assert.deepEqual(all.lanes.map(({ name }) => name), ["ask", "run", "cached", "reply", "self", "wait", "old"]);
  assert.deepEqual([all.resume, ...all.finished, ...all.unwritten].map((one) => one?.row.agentId), ["ask", "made", "fresh"]);
});

test("the restart skips what only waits and what belongs to another project", () => {
  const board = { reply: [item("other")], waiting: [item("wait")], stuck: [item("old")] };
  assert.equal(snapshot(board, {}, ({ agentId }) => agentId !== "other").resume?.row.agentId, "old");
  assert.equal(snapshot({ waiting: [item("wait")] }).resume, null);
  // What a session without a current note needs is not known yet.
  const unread = { ...item("unread"), outdated: true };
  assert.equal(snapshot({ now: [unread], reply: [item("clear")] }).resume?.row.agentId, "clear");
  assert.equal(snapshot({ now: [unread] }).resume?.row.agentId, "unread");
});

test("an old note is shown as the one before", () => {
  const old = { ...item("a", { state: "pushed", todo: "merge" }, { state: "running" }), outdated: true };
  const [step] = snapshot({ running: [old] }).lanes[0]!.steps;
  assert.deepEqual([step!.state, step!.detail], ["running", "이전 요약: pushed"]);
});
