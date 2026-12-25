import assert from "node:assert/strict";
import { test } from "node:test";
import { agentPinKey, pinItems, terminalPinKey, togglePin } from "../client/pins-model.ts";
import { toSessionRow, type ListedSession } from "../client/timeline-model.ts";

function row(id: string, extra: Partial<ListedSession> = {}) {
  const agent: ListedSession = {
    id, title: id, provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {},
    createdAt: "2026-12-01T00:00:00.000Z", lastUserMessageAt: null, pendingPermissions: [], ...extra,
  };
  return toSessionRow("h", agent, { projectName: "app" });
}

test("a pin goes first, and pressing it again removes only that one", () => {
  assert.deepEqual(togglePin(["a", "b"], "c"), ["c", "a", "b"]);
  assert.deepEqual(togglePin(["c", "a", "b"], "a"), ["c", "b"]);
});

test("a session has the same pin in the timeline as on its card", () => {
  assert.equal(row("a").key, agentPinKey("h", "a"));
});

test("the pinboard keeps pin order and shows archived sessions from the stored list", () => {
  const [live, archived, offline, shell, gone] =
    [agentPinKey("h", "live"), agentPinKey("h", "old"), agentPinKey("h", "offline"), terminalPinKey("h", "t"), agentPinKey("other", "x")];
  const { items, missing } = pinItems(
    [shell, archived, gone, live, offline],
    // An archived session can still be in the app's store for a while.
    new Map([[live, "live ref"], [archived, "old ref"]]),
    new Map([[shell, "terminal ref"]]),
    [row("live"), row("old", { archivedAt: "2026-12-02T00:00:00.000Z" }), row("offline"), row("not pinned")],
  );
  assert.deepEqual(items.map(({ kind, key }) => [kind, key]), [["terminal", shell], ["stored", archived], ["agent", live], ["stored", offline]]);
  assert.deepEqual([...missing], [["other", 1]]);
});
