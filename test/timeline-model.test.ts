import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countBy,
  dayKey,
  filterProjects,
  filterRows,
  inState,
  isOldProject,
  monthWeeks,
  namesByLatest,
  projectCards,
  shiftDay,
  shiftMonth,
  sortProjects,
  timelineItems,
  toSessionRow,
  withLiveStates,
  workspaceLabel,
  type ListedSession,
  type ProjectSort,
  type TimelineFilters,
  type TimelineItem,
} from "../client/timeline-model.ts";

process.env.TZ = "Asia/Seoul";

const NONE: TimelineFilters = { host: null, project: null, provider: null, state: null, session: null, showBackground: false, period: null, day: null };
const TODAY = "2026-12-24";

const listed: ListedSession = {
  id: "a", title: "a", provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {},
  createdAt: "2026-12-01T00:00:00.000Z", lastUserMessageAt: null, pendingPermissions: [],
};

function row(id: string, at: string | null, extra: Partial<ListedSession> = {}, project = "app") {
  const agent: ListedSession = { ...listed, id, title: id, lastUserMessageAt: at, ...extra };
  return toSessionRow("h", agent, { projectName: project });
}
const ids = (rows: { agentId: string }[]) => rows.map((r) => r.agentId);

test("a session is dated by its last prompt, not by when it was archived", () => {
  const archived = row("a", "2026-12-10T03:00:00.000Z", { archivedAt: "2026-12-23T03:00:00.000Z" });
  assert.equal(dayKey(archived.at), "2026-12-10");
  assert.equal(row("b", null).at, "2026-12-01T00:00:00.000Z");
});

test("days follow the device's time zone", () => {
  assert.equal(dayKey("2026-12-23T14:59:59.000Z"), "2026-12-23");
  assert.equal(dayKey("2026-12-23T15:00:00.000Z"), "2026-12-24");
});

test("an archived session keeps no attention state", () => {
  const flags = { requiresAttention: true, attentionReason: "permission", pendingPermissions: [{}] };
  assert.equal(row("a", null, { ...flags, archivedAt: "2026-12-02T00:00:00.000Z" }).state, "archived");
  assert.equal(row("b", null, flags).state, "waiting");
  assert.equal(row("c", null, { requiresAttention: true, attentionReason: "finished" }).state, "finished");
  assert.equal(row("d", null, { status: "error" }).state, "error");
  assert.equal(row("e", null).state, "open");
  assert.ok(inState(row("e", null), "open") && !inState(row("e", null), "attention"));
});

test("a workspace is named only when it adds to the project and title", () => {
  const label = (workspaceName: string | null, currentBranch = "main") =>
    workspaceLabel(toSessionRow("h", { ...listed, title: "Fix zoom" }, { projectName: "app", workspaceName, checkout: { currentBranch } }));
  assert.equal(label("graph-zoom"), "graph-zoom");
  assert.equal(label("feat/zoom", "feat/zoom"), "feat/zoom");
  for (const same of ["app", "main", "master", "Fix zoom", null]) assert.equal(label(same), null);
});

test("live states replace the listed ones, except for archived sessions", () => {
  const rows = [
    row("unread", null, { requiresAttention: true }),
    row("card", null),
    row("gone", null, { archivedAt: "2026-12-02T00:00:00.000Z" }),
    row("unknown", null, { status: "error" }),
  ];
  const live = new Map([["h/unread", "closed"], ["h/card", "waiting"], ["h/gone", "waiting"]]);
  assert.deepEqual(withLiveStates(rows, live).map((r) => r.state), ["open", "waiting", "archived", "error"]);
});

test("a session is closed only while it is open and its runtime has stopped", () => {
  const rows = [row("stopped", null), row("idle", null, { status: "idle" }), row("unread", null, { requiresAttention: true }), row("gone", null, { archivedAt: "2026-12-02T00:00:00.000Z" })];
  const closed = (list: typeof rows) => list.filter((r) => r.closed).map((r) => r.agentId);
  assert.deepEqual(closed(rows), ["stopped"]);
  // The live status wins: one was reopened, one stopped, and one was read.
  assert.deepEqual(closed(withLiveStates(rows, new Map([["h/stopped", "idle"], ["h/idle", "closed"], ["h/unread", "closed"], ["h/gone", "closed"]]))), ["idle", "unread"]);
  assert.deepEqual(closed(withLiveStates(rows, new Map([["h/stopped", "waiting"]]))), []);
});

const brief = (item: TimelineItem) =>
  item.type === "session" ? `${item.row.agentId}${item.last ? "." : ""}` : `${item.type === "day" ? item.day : "cache"} ${item.count}`;

test("rows are newest first under one header per day", () => {
  const items = timelineItems([
    row("old", "2026-12-22T01:00:00.000Z"),
    row("late", "2026-12-23T16:00:00.000Z"),
    row("early", "2026-12-23T15:00:00.000Z"),
  ]);
  assert.deepEqual(
    items.map(brief),
    ["2026-12-24 2", "late", "early.", "2026-12-22 1", "old."],
  );
});

test("sessions sorted by cache time come before the days, as given", () => {
  const items = timelineItems([row("other", "2026-12-23T16:00:00.000Z")], [row("low", "2026-12-22T01:00:00.000Z"), row("high", "2026-12-23T15:00:00.000Z")]);
  assert.deepEqual(items.map(brief), ["cache 2", "low", "high.", "2026-12-24 1", "other."]);
});

test("projects are ordered by their latest session, not by how many they have", () => {
  const rows = [
    row("a", "2026-12-20T03:00:00.000Z", {}, "big"),
    row("b", "2026-12-21T03:00:00.000Z", {}, "big"),
    row("c", "2026-12-23T03:00:00.000Z", {}, "recent"),
    row("d", "2026-12-10T03:00:00.000Z", {}, "recent"),
    row("e", "2026-12-21T03:00:00.000Z", {}, "also"),
    row("f", "2026-12-05T03:00:00.000Z", { archivedAt: "2026-12-24T03:00:00.000Z" }, "archived"),
  ];
  assert.deepEqual(namesByLatest(rows, (r) => r.project), ["recent", "also", "big", "archived"]);
});

test("periods include today and a picked day replaces them", () => {
  const rows = [row("today", "2026-12-23T16:00:00.000Z"), row("six", "2026-12-18T03:00:00.000Z"), row("seven", "2026-12-17T03:00:00.000Z")];
  assert.deepEqual(ids(filterRows(rows, { ...NONE, period: "today" }, TODAY)), ["today"]);
  assert.deepEqual(ids(filterRows(rows, { ...NONE, period: "7d" }, TODAY)), ["today", "six"]);
  assert.deepEqual(ids(filterRows(rows, { ...NONE, period: "today", day: "2026-12-17" }, TODAY)), ["seven"]);
});

test("a calendar number equals the rows its day shows under the other filters", () => {
  const rows = [
    row("a", "2026-12-20T03:00:00.000Z"),
    row("b", "2026-12-20T04:00:00.000Z", {}, "other"),
    row("bg", "2026-12-20T05:00:00.000Z", { background: true }),
    row("sub", "2026-12-20T06:00:00.000Z", { labels: { "paseo.parent-agent-id": "a" } }),
    row("c", "2026-12-21T03:00:00.000Z"),
  ];
  for (const filters of [NONE, { ...NONE, project: "app" }, { ...NONE, session: "main" as const }, { ...NONE, showBackground: true, period: "today" as const }]) {
    const counts = countBy(filterRows(rows, filters, TODAY, "date"), (r) => dayKey(r.at));
    for (const day of ["2026-12-20", "2026-12-21"]) assert.equal(counts.get(day), filterRows(rows, { ...filters, day }, TODAY).length);
  }
});

test("month weeks start on Sunday and hold every day once", () => {
  const weeks = monthWeeks("2026-12");
  assert.ok(weeks.every((week) => week.length === 7));
  assert.equal(weeks[0]!.indexOf("2026-12-01"), 2);
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.equal(monthWeeks("2028-02").flat().filter(Boolean).length, 29);
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
});

test("projects sort by attention, latest session, name or number of sessions", () => {
  const cards = projectCards([
    row("a", "2026-12-23T03:00:00.000Z", {}, "recent"),
    row("a2", "2026-12-01T03:00:00.000Z", {}, "recent"),
    row("b", "2026-12-24T03:00:00.000Z", { status: "running" }, "running"),
    row("c", "2026-10-01T03:00:00.000Z", { status: "error" }, "failed"),
    row("d", "2026-12-24T04:00:00.000Z", { archivedAt: "2026-12-24T05:00:00.000Z", requiresAttention: true }, "archived"),
  ]);
  const names = (sort: ProjectSort) => sortProjects(cards, sort).map((card) => card.name);
  assert.deepEqual(names("attention"), ["failed", "archived", "running", "recent"]);
  assert.deepEqual(names("recent"), ["archived", "running", "recent", "failed"]);
  assert.deepEqual(names("name"), ["archived", "failed", "recent", "running"]);
  assert.deepEqual(names("sessions"), ["recent", "archived", "running", "failed"]);
});

test("a project card counts sessions, open workspaces and hosts", () => {
  const rows = [
    row("a", "2026-12-24T03:00:00.000Z", { workspaceId: "w1", pendingPermissions: [{}] }),
    row("b", "2026-12-24T02:00:00.000Z", { workspaceId: "w1" }),
    row("c", "2026-12-24T01:00:00.000Z", { workspaceId: "w2" }),
    row("d", "2026-12-23T01:00:00.000Z", { workspaceId: "w3", archivedAt: "2026-12-24T01:00:00.000Z" }),
    { ...row("e", "2026-12-22T01:00:00.000Z", { workspaceId: "w1" }), key: "other/e", hostId: "other" },
  ];
  const [card] = projectCards(rows);
  assert.equal(card!.sessions, 5);
  assert.equal(card!.workspaces, 3, "the same id on another host is another workspace");
  assert.equal(card!.counts.get("waiting"), 1);
  assert.deepEqual(card!.hostIds, ["h", "other"]);
  assert.equal(card!.at, "2026-12-24T03:00:00.000Z");
});

test("a project card names one session per workspace, without subagents", () => {
  const [card] = projectCards([
    row("sub", "2026-12-24T09:00:00.000Z", { workspaceId: "w9", labels: { "paseo.parent-agent-id": "a" } }),
    row("a", "2026-12-24T03:00:00.000Z", { workspaceId: "w1" }),
    row("b", "2026-12-24T02:00:00.000Z", { workspaceId: "w1" }),
    row("c", "2026-12-24T01:00:00.000Z", { workspaceId: "w2" }),
    row("d", "2026-12-23T01:00:00.000Z"),
    row("e", "2026-12-22T01:00:00.000Z"),
  ]);
  assert.deepEqual(ids(card!.recent), ["a", "c", "d"]);
});

test("a project is old after 30 days unless something in it is running or needs attention", () => {
  const old = (at: string, extra: Partial<ListedSession> = {}) => isOldProject(projectCards([row("a", at, extra)])[0]!, TODAY);
  assert.equal(old("2026-11-25T03:00:00.000Z"), false);
  assert.equal(old("2026-11-24T03:00:00.000Z"), true);
  assert.equal(old("2026-11-01T03:00:00.000Z", { status: "running" }), false);
  assert.equal(old("2026-11-01T03:00:00.000Z", { requiresAttention: true }), false);
});

test("project filters combine state with the time of the last prompt", () => {
  const cards = projectCards([
    row("a", "2026-12-24T03:00:00.000Z", { status: "running" }, "running"),
    row("b", "2026-12-20T03:00:00.000Z", { requiresAttention: true }, "unread"),
    row("c", "2026-12-24T03:00:00.000Z", { archivedAt: "2026-12-24T04:00:00.000Z" }, "archived"),
    row("d", "2026-12-01T03:00:00.000Z", {}, "idle"),
  ]);
  const names = (...args: [Parameters<typeof filterProjects>[1], "state"?]) => filterProjects(cards, args[0], TODAY, args[1]).map((card) => card.name).sort();
  assert.deepEqual(names({ state: null, period: null }).length, 4);
  assert.deepEqual(names({ state: "attention", period: null }), ["unread"]);
  assert.deepEqual(names({ state: "running", period: null }), ["running"]);
  assert.deepEqual(names({ state: "open", period: null }), ["idle", "running", "unread"]);
  assert.deepEqual(names({ state: "open", period: "7d" }), ["running", "unread"]);
  assert.deepEqual(names({ state: "attention", period: "today" }), []);
  assert.deepEqual(names({ state: "attention", period: "today" }, "state"), ["archived", "running"]);
});
