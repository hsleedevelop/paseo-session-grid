import assert from "node:assert/strict";
import { test } from "node:test";
import { copyFinder, draftSession, needsReview, progressOf } from "../client/panorama-model.ts";
import type { ProjectCopy } from "../client/panorama-source.ts";
import { toSessionRow, type SessionRow } from "../client/timeline-model.ts";
import type { GitState } from "../shared/notes.ts";
import { PANORAMA_LABEL, type Intent, type Plan } from "../shared/panorama.ts";

const AT = "2027-01-01T03:00:00.000Z";
const row = (id: string, project = "app", change: Partial<SessionRow> = {}): SessionRow => ({
  ...toSessionRow("home", { id, title: id, provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {}, createdAt: AT, lastUserMessageAt: AT, pendingPermissions: [] }, { projectName: project }),
  ...change,
});
const INTENT: Intent = { draft: false, checkedOn: null, line: null, why: null, goals: null, success: null, nonGoals: null };
const copy = (hostId: string, change: Partial<ProjectCopy> = {}, intent: Intent | null = null): ProjectCopy => ({
  hostId, projectId: `${hostId}-app`, name: "app", root: "/w/app", remote: "https://git.x/team/app.git", committedAt: AT,
  docs: { intent, roadmap: null, decisions: [], large: [] }, ...change,
});
const folder = (remote: string): GitState => ({ isGit: true, cwd: "/w", worktree: true, branch: "b", dirty: false, remote, ahead: 0, unpushed: 0, behind: 0, prKnown: true, pr: null });
const find = (copies: ProjectCopy[], rows: SessionRow[] = [], git: Record<string, GitState> = {}) => copyFinder(copies, rows, git)("app")?.hostId ?? null;

test("the Mac with the documents is shown, then the one with the newest commit", () => {
  const newer = { committedAt: "2027-01-02T09:00:00+09:00" };
  assert.equal(find([copy("home"), copy("work", newer)]), "work");
  // 2027-01-02T03:00 in Korea is before 2027-01-01T20:00 in UTC.
  assert.equal(find([copy("home", { committedAt: "2027-01-02T03:00:00+09:00" }), copy("work", { committedAt: "2027-01-01T20:00:00Z" })]), "work");
  // Documents kept out of Git are on one Mac only, whose last commit can be older.
  assert.equal(find([copy("home", {}, INTENT), copy("work", newer)]), "home");
  assert.equal(find([copy("home", {}, INTENT), copy("work", newer, INTENT)]), "work");
});

test("a copy is the project's by its repository, also under another name", () => {
  const renamed = { name: "app-work", remote: "git@git.x:team/app.git" };
  assert.equal(find([copy("home"), copy("work", renamed, INTENT)]), "work");
  // This Mac has the project only as a session's folder.
  assert.equal(find([copy("work", renamed)], [row("a")], { a: folder("https://git.x/team/app") }), "work");
  assert.equal(find([copy("work", { name: "app-tools", remote: "https://git.x/team/app-tools" }, INTENT)]), null);
});

test("a folder of a repository does not take the documents of the whole", () => {
  const whole = copy("home", { name: "whole", projectId: "whole" }, INTENT);
  const part = copy("home", { remote: null, projectId: "part" });
  assert.equal(copyFinder([whole, part], [row("a")], { a: folder("https://git.x/team/app") })("app")?.projectId, "part");
});

test("without a repository a copy goes by its name", () => {
  assert.equal(find([copy("home", { remote: null, committedAt: null })]), "home");
  assert.equal(find([copy("home", { remote: null, name: "other" }, INTENT)]), null);
  // The same name can be another repository, which the sessions' folders tell.
  assert.equal(find([copy("home"), copy("work", { remote: "https://git.y/me/app" }, INTENT)], [row("a")], { a: folder("https://git.x/team/app") }), "home");
});

test("the session that drafts a project is the open one on that Mac", () => {
  const labels = { labels: [PANORAMA_LABEL, "draft"] };
  const rows = [row("plain"), row("old", "app", { ...labels, state: "archived" }), row("other", "tools", labels), row("away", "app", { ...labels, hostId: "work" }), row("drafting", "app", labels)];
  assert.equal(draftSession(rows, copy("home"))?.agentId, "drafting");
  assert.equal(draftSession(rows, copy("home", { name: "none" })), null);
});

test("a stage's progress is that of all its plans that could be read", () => {
  const plan = (done: number, total: number, problem: Plan["problem"] = null): Plan => ({ path: "p.md", done, total, problem });
  assert.deepEqual(progressOf([plan(2, 2), plan(1, 3), plan(0, 0, "missing")]), { done: 3, total: 5 });
  // No checkbox is no progress, not 0%.
  assert.equal(progressOf([plan(0, 0), plan(0, 0, "missing")]), null);
});

test("a roadmap needs a review once its confirmation is more than 30 days old", () => {
  const now = new Date(2027, 1, 1, 9).getTime();
  const of = (checkedOn: string | null, draft = false) => needsReview({ draft, checkedOn, sources: [], stages: [] }, now);
  assert.deepEqual([of("2027-01-02"), of("2027-01-01"), of(null), of("2026-01-01", true)], [false, true, false, false]);
});
