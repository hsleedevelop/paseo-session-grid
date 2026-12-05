import { getPaseoClient } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState } from "react";
import { toolTarget } from "./tool-detail";
import { runningSubagents, useProviderSubagents, type ProviderSubagent } from "./use-provider-subagents";

export interface PendingPermission {
  id: string;
  name: string;
  target: string | null;
}

/** Live fields the client store does not carry: pending approvals and the running turn's start. */
export interface AgentLive {
  pending: readonly PendingPermission[];
  turnStartedAt: string | null;
  attentionSince: string | null;
  /** Provider subagents running inside this agent, from push events. */
  subagents: readonly ProviderSubagent[];
}

export type AgentLiveMap = ReadonlyMap<string, AgentLive>;

const EMPTY: AgentLiveMap = new Map();

const PAGE_LIMIT = 200; // the daemon rejects larger pages
const MAX_PAGES = 5;

async function listOpenAgents(hostId: string) {
  const agents = getPaseoClient(hostId).agents;
  const filter = { statuses: ["initializing", "running", "idle", "error"] as ("initializing" | "running" | "idle" | "error")[] };
  let page = await agents.list({ filter, page: { limit: PAGE_LIMIT } });
  const entries = [...page.entries];
  for (let index = 1; index < MAX_PAGES && page.pageInfo.hasMore && page.pageInfo.nextCursor; index++) {
    page = await agents.list({ filter, page: { limit: PAGE_LIMIT, cursor: page.pageInfo.nextCursor } });
    entries.push(...page.entries);
  }
  return entries;
}

export const liveKey = (hostId: string, agentId: string) => `${hostId}/${agentId}`;

const POLL_MS = 2_000;

/*
 * One poller for the whole plugin instance. The sidebar and the grid both read pending approvals,
 * so they share a single list request per host every two seconds instead of polling separately.
 */
interface Subscriber {
  hosts: readonly string[];
  notify: () => void;
}
const subscribers = new Set<Subscriber>();
const byHost = new Map<string, ReadonlyMap<string, AgentLive>>();
let timer: ReturnType<typeof setInterval> | null = null;
let inFlight = false;

function toLive(agent: Awaited<ReturnType<typeof listOpenAgents>>[number]["agent"]): AgentLive {
  return {
    pending: agent.pendingPermissions.map((request) => ({
      id: request.id,
      name: request.title ?? request.name,
      target: request.detail ? toolTarget(request.detail) : (request.description ?? null),
    })),
    turnStartedAt: agent.activeTurn?.startedAt ?? null,
    attentionSince: agent.attentionTimestamp ?? null,
    subagents: [],
  };
}

async function pollAll(): Promise<void> {
  if (inFlight) return;
  inFlight = true;
  try {
    const hosts = new Set([...subscribers].flatMap((subscriber) => subscriber.hosts));
    await Promise.all(
      [...hosts].map(async (hostId) => {
        try {
          const entries = await listOpenAgents(hostId);
          byHost.set(hostId, new Map(entries.map(({ agent }) => [liveKey(hostId, agent.id), toLive(agent)])));
        } catch {
          // An unreachable host keeps no live data; its tiles fall back to the store snapshot.
          byHost.delete(hostId);
        }
      }),
    );
    for (const subscriber of subscribers) subscriber.notify();
  } finally {
    inFlight = false;
  }
}

function subscribe(subscriber: Subscriber): () => void {
  subscribers.add(subscriber);
  timer ??= setInterval(() => void pollAll(), POLL_MS);
  void pollAll();
  return () => {
    subscribers.delete(subscriber);
    if (subscribers.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/**
 * Pending approvals and turn timing for agents on `hostIds`, refreshed every two seconds while
 * `active`. The plugin client store has no pending-permission data, so this is the only way to
 * tell "waiting for approval" from "running".
 */
export function useHostAgents(hostIds: readonly string[], active: boolean): AgentLiveMap {
  const [version, setVersion] = useState(0);
  const hostKey = hostIds.join(",");
  const subagentVersion = useProviderSubagents(active ? hostIds : []);

  useEffect(() => {
    if (!active || hostKey === "") return;
    return subscribe({ hosts: hostKey.split(","), notify: () => setVersion((value) => value + 1) });
  }, [hostKey, active]);

  return useMemo(() => {
    if (hostKey === "") return EMPTY;
    const merged = new Map<string, AgentLive>();
    for (const hostId of hostKey.split(",")) {
      for (const [key, value] of byHost.get(hostId) ?? []) {
        const agentId = key.slice(hostId.length + 1);
        merged.set(key, { ...value, subagents: runningSubagents(hostId, agentId) });
      }
    }
    return merged;
    // `version` marks a finished poll; the data lives in `byHost`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostKey, version, subagentVersion]);
}
