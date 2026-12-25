/** Pure logic of pinned sessions: their keys and what the pinboard shows. */
import type { SessionRow } from "./timeline-model";

/** The same key as a timeline row's, so a session has one pin wherever it is shown. */
export const agentPinKey = (hostId: string, agentId: string) => `${hostId}/${agentId}`;
export const terminalPinKey = (hostId: string, terminalId: string) => `${hostId}/terminal/${terminalId}`;

/** Pins or unpins one session; a new pin goes first. */
export function togglePin(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((other) => other !== key) : [key, ...keys];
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
      const hostId = key.slice(0, key.indexOf("/"));
      missing.set(hostId, (missing.get(hostId) ?? 0) + 1);
    }
  }
  return { items, missing };
}
