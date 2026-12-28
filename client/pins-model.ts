/** Pure logic of pinned sessions: their keys and what the pinboard shows. */
import type { SessionRow, SessionState } from "./timeline-model";

/** The same key as a timeline row's, so a session has one pin wherever it is shown. */
export const agentPinKey = (hostId: string, agentId: string) => `${hostId}/${agentId}`;
export const terminalPinKey = (hostId: string, terminalId: string) => `${hostId}/terminal/${terminalId}`;

/** The pin key of the chat or terminal in a workspace's focused tab; null for any other tab. */
export function focusedPinKey(
  hostId: string,
  layout: { focusedTabId: string | null; tabs: readonly { id: string; panelId: string; params: Readonly<Record<string, unknown>> }[] },
): string | null {
  const tab = layout.tabs.find(({ id }) => id === layout.focusedTabId);
  if (tab?.panelId === "paseo/agent" && typeof tab.params.agentId === "string") return agentPinKey(hostId, tab.params.agentId);
  if (tab?.panelId === "paseo/terminal" && typeof tab.params.terminalId === "string") return terminalPinKey(hostId, tab.params.terminalId);
  return null;
}

/**
 * What a device stores. A host keeps the pins of its own sessions, so every device shows the same
 * ones; the device has a copy for while the host is away, and the only record for a host that has
 * not taken its pins yet: one never connected since, or without this version of the plugin.
 */
export interface DevicePins {
  /** Newest pin first. */
  keys: string[];
  /** When each was pinned; missing for pins saved before times were kept. */
  at: Record<string, number>;
  /** Hosts that took this device's pins. From then on the host decides. */
  synced: string[];
}

/** The pins of each host that has answered: when each was pinned, by its key without the host. */
export type HostPins = ReadonlyMap<string, ReadonlyMap<string, number>>;

export function splitPinKey(key: string): { hostId: string; id: string } {
  const slash = key.indexOf("/");
  return { hostId: key.slice(0, slash), id: key.slice(slash + 1) };
}

/** Pins without a time keep their order and come after every pin that has one. */
const devicePinTime = ({ keys, at }: DevicePins, key: string) => at[key] ?? -keys.indexOf(key);

function mergedTimes(device: DevicePins, hosts: HostPins): Map<string, number> {
  const times = new Map<string, number>();
  for (const key of device.keys) {
    const { hostId } = splitPinKey(key);
    if (!hosts.has(hostId) || !device.synced.includes(hostId)) times.set(key, devicePinTime(device, key));
  }
  for (const [hostId, pins] of hosts) for (const [id, at] of pins) times.set(`${hostId}/${id}`, at);
  return times;
}

const newestFirst = (times: ReadonlyMap<string, number>) =>
  [...times].sort(([a, atA], [b, atB]) => atB - atA || (a < b ? -1 : 1)).map(([key]) => key);

/** Every pin to show, newest first. */
export const mergePins = (device: DevicePins, hosts: HostPins): string[] => newestFirst(mergedTimes(device, hosts));

/** Pins or unpins one session in the device's own list. */
export function setDevicePin(device: DevicePins, key: string, pinned: boolean, now: number): DevicePins {
  const times = new Map(device.keys.filter((other) => other !== key).map((other) => [other, devicePinTime(device, other)]));
  if (pinned) times.set(key, now);
  return { ...device, keys: newestFirst(times), at: Object.fromEntries(times) };
}

/**
 * What is left to do for the device and the hosts to agree. `uploads` are pins a host has not taken
 * yet; once it has them all, the host counts as synced. `save` is the device's list, null when it
 * needs no change.
 */
export function planPinSync(
  device: DevicePins,
  hosts: HostPins,
): { uploads: ReadonlyMap<string, { id: string; at: number }[]>; save: DevicePins | null } {
  const uploads = new Map<string, { id: string; at: number }[]>();
  for (const key of device.keys) {
    const { hostId, id } = splitPinKey(key);
    const pins = hosts.get(hostId);
    if (!pins || pins.has(id) || device.synced.includes(hostId)) continue;
    uploads.set(hostId, [...(uploads.get(hostId) ?? []), { id, at: devicePinTime(device, key) }]);
  }
  const times = mergedTimes(device, hosts);
  const taken = [...hosts.keys()].filter((hostId) => !uploads.has(hostId) && !device.synced.includes(hostId));
  const next: DevicePins = { keys: newestFirst(times), at: Object.fromEntries(times), synced: [...device.synced, ...taken] };
  const same =
    taken.length === 0 && next.keys.length === device.keys.length && next.keys.every((key, index) => key === device.keys[index] && next.at[key] === device.at[key]);
  return { uploads, save: same ? null : next };
}

export type PinItem<Agent, Terminal> =
  | { kind: "agent"; key: string; ref: Agent }
  | { kind: "terminal"; key: string; ref: Terminal }
  /** Archived, or on a host that is not connected: only the stored details are known. */
  | { kind: "stored"; key: string; row: SessionRow };

/**
 * The pinboard's cards in pin order. `missing` counts pins without a card by host: a deleted
 * session, a closed terminal, or a host whose sessions have not been read.
 */
export function pinItems<Agent, Terminal>(
  keys: readonly string[],
  agents: ReadonlyMap<string, Agent>,
  terminals: ReadonlyMap<string, Terminal>,
  rows: readonly SessionRow[],
): { items: PinItem<Agent, Terminal>[]; missing: ReadonlyMap<string, number> } {
  const pinned = new Set(keys);
  const stored = new Map(rows.filter((row) => pinned.has(row.key)).map((row) => [row.key, row]));
  const items: PinItem<Agent, Terminal>[] = [];
  const missing = new Map<string, number>();
  for (const key of pinned) {
    const agent = agents.get(key);
    const terminal = terminals.get(key);
    const row = stored.get(key);
    if (agent !== undefined && row?.state !== "archived") items.push({ kind: "agent", key, ref: agent });
    else if (terminal !== undefined) items.push({ kind: "terminal", key, ref: terminal });
    else if (row) items.push({ kind: "stored", key, row });
    else {
      const { hostId } = splitPinKey(key);
      missing.set(hostId, (missing.get(hostId) ?? 0) + 1);
    }
  }
  return { items, missing };
}

/** What the pinboard filters and sorts a card by. */
export interface PinFacts {
  key: string;
  hostId: string;
  kind: "chat" | "terminal";
  /** Null for a terminal without a status, and for a chat until its host's list is read. */
  state: SessionState | null;
  project: string | null;
  title: string;
  /** The last prompt, as in the timeline. Terminals have none. */
  at: string | null;
}

export interface PinFilters {
  host: string | null;
  kind: PinFacts["kind"] | null;
  state: SessionState | null;
  project: string | null;
}

/** Pins that pass every filter but `except`, whose control counts within the rest. */
export function filterPins<Pin extends PinFacts>(pins: readonly Pin[], filters: PinFilters, except?: keyof PinFilters): Pin[] {
  const passes = (name: keyof PinFilters, value: string | null) => name === except || filters[name] === null || filters[name] === value;
  return pins.filter((pin) => passes("host", pin.hostId) && passes("kind", pin.kind) && passes("state", pin.state) && passes("project", pin.project));
}

export type PinSort = "pinned" | "status" | "recent" | "name";

/** The grid's status order; terminals without a status come after open chats. */
const STATE_ORDER: readonly (SessionState | null)[] = ["waiting", "error", "running", "finished", "open", null, "archived"];

/** `pins` come in pin order, which also settles ties. */
export function sortPins<Pin extends PinFacts>(pins: readonly Pin[], sort: PinSort): Pin[] {
  const sorted = [...pins];
  if (sort === "status") sorted.sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
  if (sort === "recent") sorted.sort((a, b) => Date.parse(b.at ?? "1970-01-01") - Date.parse(a.at ?? "1970-01-01"));
  if (sort === "name") sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }));
  return sorted;
}
