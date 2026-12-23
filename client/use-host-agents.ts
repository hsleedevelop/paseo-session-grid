import { getPaseoClient } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState } from "react";
import { latestGenUiReply } from "./genui-reply";
import { toolTarget } from "./tool-detail";
import { shared } from "./shared-state";
import { runningSubagents, useProviderSubagents, type ProviderSubagent } from "./use-provider-subagents";

export interface PendingPermission {
  id: string;
  name: string;
  target: string | null;
  /** The whole request, for answering it from the card. */
  request: PermissionRequest;
}

/** Live fields the client store does not carry: pending approvals and the running turn's start. */
export interface AgentLive {
  pending: readonly PendingPermission[];
  turnStartedAt: string | null;
  attentionSince: string | null;
  awaitingReplySince: string | null;
  /** Hidden from Paseo's lists and from the grid's cards, but its approvals still block work. */
  background: boolean;
  /** When the agent last produced output, in this device's time. */
  lastOutputAt: number;
  /** Provider subagents running inside this agent, from push events. */
  subagents: readonly ProviderSubagent[];
}

export type AgentLiveMap = ReadonlyMap<string, AgentLive>;

const EMPTY: AgentLiveMap = new Map();

const PAGE_LIMIT = 200; // the daemon rejects larger pages
const MAX_PAGES = 5;

async function listOpenAgents(hostId: string) {
  const agents = getPaseoClient(hostId).agents;
  const filter = { includeBackground: true, statuses: ["initializing", "running", "idle", "error"] as ("initializing" | "running" | "idle" | "error")[] };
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
const REPLY_CHECKS_PER_HOST = 4;
const REPLY_RETRY_MS = 30_000;
type ListedAgent = Awaited<ReturnType<typeof listOpenAgents>>[number]["agent"];
export type PermissionRequest = ListedAgent["pendingPermissions"][number];

interface ReplyCheck {
  updatedAt: string;
  lastUserMessageAt: string | null;
  since: string | null;
  retryAt: number;
}

const replyChecks = shared.replyChecks as Map<string, Map<string, ReplyCheck>>;
const scanningHosts = new Set<string>();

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

/**
 * `updatedAt` moves with every streamed event, but on the host's clock. Once this device has seen it
 * move, the time it was seen counts instead, so a host with a wrong clock does not look stalled.
 */
const outputSeen = new Map<string, { updatedAt: string; at: number }>();

function lastOutputAt(key: string, updatedAt: string): number {
  const seen = outputSeen.get(key);
  if (seen?.updatedAt === updatedAt) return seen.at;
  const at = seen ? Date.now() : Math.min(Date.now(), Date.parse(updatedAt));
  outputSeen.set(key, { updatedAt, at });
  return at;
}

function toLive(hostId: string, agent: ListedAgent, awaitingReplySince: string | null): AgentLive {
  return {
    pending: agent.pendingPermissions.map((request) => ({
      id: request.id,
      name: request.title ?? request.name,
      target: request.detail ? toolTarget(request.detail) : (request.description ?? null),
      request,
    })),
    turnStartedAt: agent.activeTurn?.startedAt ?? null,
    // An agent stops producing output when it asks, so without a timestamp its last output is the time it asked.
    attentionSince: awaitingReplySince ?? agent.attentionTimestamp ?? (agent.pendingPermissions.length > 0 ? agent.updatedAt : null),
    awaitingReplySince,
    background: agent.background ?? false,
    lastOutputAt: lastOutputAt(liveKey(hostId, agent.id), agent.updatedAt),
    subagents: [],
  };
}

function updateHostAgents(hostId: string, entries: Awaited<ReturnType<typeof listOpenAgents>>): void {
  const previous = replyChecks.get(hostId);
  const checks = new Map<string, ReplyCheck>();
  const live = new Map<string, AgentLive>();
  const candidates: { agent: ListedAgent; check: ReplyCheck }[] = [];
  const now = Date.now();

  for (const { agent } of entries) {
    let awaitingReplySince: string | null = null;
    if (
      agent.status === "idle" && !agent.activeTurn && !agent.background && !agent.internal &&
      agent.pendingPermissions.length === 0 && agent.attentionReason !== "permission" && agent.attentionReason !== "error"
    ) {
      const cached = previous?.get(agent.id);
      const samePrompt = cached?.lastUserMessageAt === agent.lastUserMessageAt;
      const check = cached && samePrompt && cached.updatedAt === agent.updatedAt ? cached : {
        updatedAt: agent.updatedAt,
        lastUserMessageAt: agent.lastUserMessageAt,
        since: samePrompt ? cached?.since ?? null : null,
        retryAt: 0,
      };
      checks.set(agent.id, check);
      if (check.retryAt <= now) candidates.push({ agent, check });
      awaitingReplySince = check.since;
    }
    live.set(liveKey(hostId, agent.id), toLive(hostId, agent, awaitingReplySince));
  }

  replyChecks.set(hostId, checks);
  byHost.set(hostId, live);
  if (candidates.length === 0 || scanningHosts.has(hostId)) return;

  // Check new turns first. Timeline reads run independently of approval polling.
  candidates.sort((left, right) => right.agent.updatedAt.localeCompare(left.agent.updatedAt));
  scanningHosts.add(hostId);
  const agents = getPaseoClient(hostId).agents;
  void Promise.all(candidates.slice(0, REPLY_CHECKS_PER_HOST).map(async ({ agent, check }) => {
    try {
      const page = await agents.ref(agent.id).timeline.refetch({
        direction: "tail", limit: 24, wholeTurns: true, projection: "projected",
      });
      if (page.error) throw new Error(page.error);
      if (page.agent && (page.agent.status !== "idle" || page.agent.lastUserMessageAt !== agent.lastUserMessageAt)) return;
      check.since = latestGenUiReply(page.entries);
      check.retryAt = Infinity;
    } catch {
      check.retryAt = Date.now() + REPLY_RETRY_MS;
    }
  })).finally(() => scanningHosts.delete(hostId));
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
          updateHostAgents(hostId, entries);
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

/** Reads the hosts now instead of at the next poll. Resolves to the hosts that could not be read. */
export async function refreshHosts(hostIds: readonly string[]): Promise<string[]> {
  const failed: string[] = [];
  await Promise.all(
    hostIds.map(async (hostId) => {
      try {
        updateHostAgents(hostId, await listOpenAgents(hostId));
      } catch {
        byHost.delete(hostId);
        failed.push(hostId);
      }
    }),
  );
  for (const subscriber of subscribers) subscriber.notify();
  return failed;
}

/** What the last read of these hosts found. */
export function currentLive(hostIds: readonly string[]): AgentLiveMap {
  return new Map(hostIds.flatMap((hostId) => [...(byHost.get(hostId) ?? [])]));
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
