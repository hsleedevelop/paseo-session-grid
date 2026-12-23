import type { AgentLiveMap } from "./use-host-agents";

export const NEXT_WAITING_SCREEN = "next-waiting";

/** `at` changes on every call, so asking again while the screen is open moves on. */
export const nextWaitingScreen = () => ({ screenId: NEXT_WAITING_SCREEN, params: { at: String(Date.now()) } });

export interface Waiting {
  /** `hostId/agentId`, as in the live map. */
  key: string;
  since: string;
}

const order = (left: Waiting, right: Waiting) => left.since.localeCompare(right.since) || left.key.localeCompare(right.key);

/** Every session waiting for an approval or a reply, longest first, whatever the grid's filters are. */
export function waitingQueue(live: AgentLiveMap): Waiting[] {
  const queue: Waiting[] = [];
  for (const [key, agent] of live) {
    if (agent.pending.length > 0 || agent.awaitingReplySince) {
      queue.push({ key, since: agent.awaitingReplySince ?? agent.attentionSince ?? agent.turnStartedAt ?? "" });
    }
  }
  return queue.sort(order);
}

/** The session after the one opened last, wrapping around; an answered one keeps its place in line. */
export function nextInQueue(queue: readonly Waiting[], cursor: Waiting | null): Waiting | null {
  return (cursor && queue.find((entry) => order(entry, cursor) > 0)) ?? queue[0] ?? null;
}
