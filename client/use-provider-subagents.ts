import { getPaseoClient } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";

export interface ProviderSubagent {
  id: string;
  title: string | null;
  status: "running" | "completed" | "failed" | "canceled";
}

/*
 * Subagents a provider runs inside one Paseo agent (Claude Code's Task agents, shown as
 * "In session" elsewhere). Paseo sends them as `agent.provider_subagents.update` events; the list
 * call is not public, so subagents that started before this client subscribed appear only once
 * they emit an update or a timeline item. One subscription per host, shared by every surface.
 */
const byParent = new Map<string, Map<string, ProviderSubagent>>();
const listeners = new Set<() => void>();
const hostSubscriptions = new Map<string, { users: number; release: () => void }>();

export const parentKey = (hostId: string, agentId: string) => `${hostId}/${agentId}`;

function emit() {
  for (const listener of listeners) listener();
}

function upsert(key: string, subagent: ProviderSubagent) {
  const map = byParent.get(key) ?? new Map<string, ProviderSubagent>();
  map.set(subagent.id, subagent);
  byParent.set(key, map);
}

function retainHost(hostId: string): () => void {
  const existing = hostSubscriptions.get(hostId);
  if (existing) {
    existing.users += 1;
  } else {
    let release = () => {};
    try {
      const subscription = getPaseoClient(hostId).observeEvents(["agent.provider_subagents.update"]);
      const stop = subscription.subscribe({
        snapshot() {},
        update(message) {
          if (message.type !== "agent.provider_subagents.update") return;
          const payload = message.payload;
          if (payload.kind === "upsert") {
            const { subagent } = payload;
            upsert(parentKey(hostId, subagent.parentAgentId), {
              id: subagent.id,
              title: subagent.title,
              status: subagent.status,
            });
          } else if (payload.kind === "timeline") {
            // Output from a subagent we have not seen: it is working.
            const key = parentKey(hostId, payload.parentAgentId);
            if (byParent.get(key)?.has(payload.subagentId)) return;
            upsert(key, { id: payload.subagentId, title: null, status: "running" });
          } else {
            byParent.get(parentKey(hostId, payload.parentAgentId))?.delete(payload.subagentId);
          }
          emit();
        },
      });
      release = () => {
        stop();
        void subscription.release();
      };
    } catch {
      // A host without the event stream shows agents without subagent counts.
    }
    hostSubscriptions.set(hostId, { users: 1, release });
  }
  return () => {
    const entry = hostSubscriptions.get(hostId);
    if (!entry) return;
    entry.users -= 1;
    if (entry.users === 0) {
      entry.release();
      hostSubscriptions.delete(hostId);
    }
  };
}

export function runningSubagents(hostId: string, agentId: string): readonly ProviderSubagent[] {
  return [...(byParent.get(parentKey(hostId, agentId))?.values() ?? [])].filter((s) => s.status === "running");
}

/** Re-renders on subagent changes for the given hosts; read counts with runningSubagents(). */
export function useProviderSubagents(hostIds: readonly string[]): number {
  const [version, setVersion] = useState(0);
  const hostKey = hostIds.join(",");
  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    listeners.add(listener);
    const releases = hostKey === "" ? [] : hostKey.split(",").map(retainHost);
    return () => {
      listeners.delete(listener);
      for (const release of releases) release();
    };
  }, [hostKey]);
  return version;
}
