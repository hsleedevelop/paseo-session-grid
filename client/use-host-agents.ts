import { getPaseoClient } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useState } from "react";
import { latestGenUiReply } from "./genui-reply";
import { replyWaitSince } from "./reply-wait-source";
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
  /** How long the agent had produced no output when it was last read. */
  silentMs: number;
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

function silentFor(key: string, updatedAt: string): number {
  const now = Date.now();
  let seen = outputSeen.get(key);
  if (seen?.updatedAt !== updatedAt) {
    seen = { updatedAt, at: seen ? now : Math.min(now, Date.parse(updatedAt)) };
    outputSeen.set(key, seen);
  }
  return now - seen.at;
}

/**
 * Paseo does not say when a request was made, and an agent can go on producing output while one is
 * pending. The first sighting is kept; its last output is the best guess for one already pending.
 */
function pendingSince(hostId: string, agent: ListedAgent): string | null {
  const seen = shared.requestsSeen.get(hostId);
  return agent.pendingPermissions.map((request) => seen?.get(`${agent.id}/${request.id}`) ?? agent.updatedAt).sort()[0] ?? null;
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
    attentionSince: awaitingReplySince ?? pendingSince(hostId, agent) ?? agent.attentionTimestamp ?? null,
    awaitingReplySince,
    background: agent.background ?? false,
    silentMs: silentFor(liveKey(hostId, agent.id), agent.updatedAt),
    subagents: [],
  };
}

/** Resolves when the timelines it checks for an unanswered reply form have been read. */
async function updateHostAgents(hostId: string, entries: Awaited<ReturnType<typeof listOpenAgents>>): Promise<void> {
  const requestsSeen = shared.requestsSeen.get(hostId);
  shared.requestsSeen.set(
    hostId,
    new Map(
      entries.flatMap(({ agent }) =>
        agent.pendingPermissions.map((request): [string, string] => {
          const key = `${agent.id}/${request.id}`;
          return [key, requestsSeen?.get(key) ?? agent.updatedAt];
        }),
      ),
    ),
  );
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
      awaitingReplySince = check.since ?? replyWaitSince(hostId, agent);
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
  await Promise.all(candidates.slice(0, REPLY_CHECKS_PER_HOST).map(async ({ agent, check }) => {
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
          void updateHostAgents(hostId, entries);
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

const REFRESH_TIMEOUT_MS = 5_000;

/**
 * Reads the hosts now instead of at the next poll, unanswered reply forms included. Resolves to the
 * hosts that could not be read in time, so one slow host does not hold up the others.
 */
export async function refreshHosts(hostIds: readonly string[]): Promise<string[]> {
  const failed: string[] = [];
  await Promise.all(
    hostIds.map(async (hostId) => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("timeout")), REFRESH_TIMEOUT_MS);
      });
      const read = async () => {
        await updateHostAgents(hostId, await listOpenAgents(hostId));
        // The reply checks landed after the snapshot was built.
        for (const [key, live] of byHost.get(hostId) ?? []) {
          const since = replyChecks.get(hostId)?.get(key.slice(hostId.length + 1))?.since;
          if (since) (live as { awaitingReplySince: string | null }).awaitingReplySince = since;
        }
      };
      try {
        await Promise.race([read(), late]);
      } catch {
        failed.push(hostId);
      } finally {
        clearTimeout(timeout);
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
