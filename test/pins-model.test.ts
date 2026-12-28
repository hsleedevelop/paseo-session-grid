import assert from "node:assert/strict";
import { test } from "node:test";
import { agentPinKey, filterPins, focusedPinKey, mergePins, pinItems, planPinSync, setDevicePin, sortPins, terminalPinKey, type DevicePins, type PinFacts, type PinFilters, type PinSort } from "../client/pins-model.ts";
import { toSessionRow, type ListedSession } from "../client/timeline-model.ts";

function row(id: string, extra: Partial<ListedSession> = {}) {
  const agent: ListedSession = {
    id, title: id, provider: "claude", model: null, cwd: "/w/app", status: "closed", labels: {},
    createdAt: "2026-12-01T00:00:00.000Z", lastUserMessageAt: null, pendingPermissions: [], ...extra,
  };
  return toSessionRow("h", agent, { projectName: "app" });
}

/** Hosts with their stored pins, and what each device does once it hears from them. */
function world(...hostIds: string[]) {
  const hosts = new Map(hostIds.map((id) => [id, new Map<string, number>()]));
  return {
    hosts,
    /** Runs a device's sync until there is nothing left to do. */
    settle(device: DevicePins): DevicePins {
      for (let round = 0; round < 5; round++) {
        const { uploads, save } = planPinSync(device, hosts);
        for (const [hostId, pins] of uploads) for (const { id, at } of pins) if (!hosts.get(hostId)!.has(id)) hosts.get(hostId)!.set(id, at);
        if (save) device = save;
        else if (uploads.size === 0) return device;
      }
      throw new Error("never settles");
    },
  };
}
const device = (...keys: string[]): DevicePins => ({ keys, at: {}, synced: [] });

test("pins kept on one device reach another, in order", () => {
  const { hosts, settle } = world("home", "work");
  const mac = settle(device("work/a", "home/b", "home/terminal/c"));
  const other = settle(device());
  assert.deepEqual(mergePins(other, hosts), ["work/a", "home/b", "home/terminal/c"]);
  assert.deepEqual(mergePins(mac, hosts), mergePins(other, hosts));
});

test("a pin removed on one device does not come back from another", () => {
  const { hosts, settle } = world("home");
  const mac = settle(device("home/a", "home/b"));
  const other = settle(device());
  hosts.get("home")!.delete("a");
  assert.deepEqual(mergePins(mac, hosts), ["home/b"]);
  assert.deepEqual(settle(mac).keys, ["home/b"]);
  assert.deepEqual(settle(other).keys, ["home/b"]);
});

test("the pins of a host that is away stay, and those it never took wait for it", () => {
  const { hosts, settle } = world("home", "work");
  const mac = settle(device("home/a", "work/b", "old/c"));
  assert.deepEqual(mac.synced, ["home", "work"]);
  hosts.delete("work");
  assert.deepEqual(mergePins(mac, hosts), ["home/a", "work/b", "old/c"]);
  hosts.set("old", new Map());
  settle(mac);
  assert.deepEqual([...hosts.get("old")!.keys()], ["c"]);
});

test("a pin on a device goes first, and removing it leaves the rest", () => {
  const pinned = setDevicePin(device("h/a", "h/b"), "h/c", true, 5);
  assert.deepEqual(pinned.keys, ["h/c", "h/a", "h/b"]);
  assert.deepEqual(setDevicePin(pinned, "h/a", false, 6).keys, ["h/c", "h/b"]);
});

test("a session has the same pin in the timeline as on its card", () => {
  assert.equal(row("a").key, agentPinKey("h", "a"));
});

test("the Command Center pins the chat or terminal in the focused tab, and nothing for other tabs", () => {
  const tabs = [
    { id: "1", panelId: "paseo/agent", params: { agentId: "a" } },
    { id: "2", panelId: "paseo/terminal", params: { terminalId: "t" } },
    { id: "3", panelId: "paseo/subagent", params: { parentAgentId: "a", subagentId: "s" } },
  ];
  const focused = (focusedTabId: string | null) => focusedPinKey("h", { focusedTabId, tabs });
  assert.deepEqual(["1", "2", "3", null].map(focused), [agentPinKey("h", "a"), terminalPinKey("h", "t"), null, null]);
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

const pin = (key: string, extra: Partial<PinFacts> = {}): PinFacts =>
  ({ key, hostId: "h", kind: "chat", state: "open", project: "app", title: key, at: "2026-12-01T00:00:00.000Z", ...extra });
const keysOf = (pins: readonly PinFacts[]) => pins.map(({ key }) => key);

test("pinboard filters combine, and a control counts without its own filter", () => {
  const pins = [pin("a", { state: "waiting" }), pin("b", { state: "waiting", project: "web" }), pin("c"), pin("t", { kind: "terminal", state: null })];
  const filters: PinFilters = { host: "h", kind: "chat", state: "waiting", project: "app" };
  assert.deepEqual(keysOf(filterPins(pins, filters)), ["a"]);
  assert.deepEqual(keysOf(filterPins(pins, filters, "project")), ["a", "b"]);
  assert.deepEqual(keysOf(filterPins(pins, filters, "state")), ["a", "c"]);
});

test("the pinboard sorts by pin, status, last prompt and name, with ties in pin order", () => {
  const pins = [
    pin("Zoo", { state: "archived", at: "2026-12-03T00:00:00.000Z" }),
    pin("shell", { kind: "terminal", state: null, at: null }),
    pin("beta 10"),
    pin("beta 2", { state: "waiting", at: "2026-12-02T00:00:00.000Z" }),
    pin("alpha"),
  ];
  const sorted = (sort: PinSort) => keysOf(sortPins(pins, sort));
  assert.deepEqual(sorted("pinned"), keysOf(pins));
  assert.deepEqual(sorted("status"), ["beta 2", "beta 10", "alpha", "shell", "Zoo"]);
  assert.deepEqual(sorted("recent"), ["Zoo", "beta 2", "beta 10", "alpha", "shell"]);
  assert.deepEqual(sorted("name"), ["alpha", "beta 2", "beta 10", "shell", "Zoo"]);
});
