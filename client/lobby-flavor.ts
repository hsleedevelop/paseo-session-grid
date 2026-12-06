import type { AgentRef } from "@getpaseo/plugin/client";
import type { AgentStatusFilter } from "./filters";
import type { LabEmoteTile } from "./lab-sprite";
import { liveKey, type AgentLiveMap, type PendingPermission } from "./use-host-agents";

export type LabPose = "running" | "waiting" | "error" | "standing" | "resting" | "drinking" | "stretching" | "lying";

export interface OfficeMoodAgent {
  ref: AgentRef;
  status: AgentStatusFilter;
}

export interface OfficeMood {
  headline: string;
  tone: "danger" | "warning" | "accent" | "success" | "muted";
  icon: "Flame" | "Bell" | "Zap" | "Coffee" | "Moon";
  urgentAgent: AgentRef | null;
  actionLabel: string | null;
  internCount: number;
}

const COFFEE_QUIPS = [
  "Coffee break",
  "Refilling mug…",
  "Done! Grabbing coffee",
  "Fresh brew, ready",
] as const;

const READY_QUIPS = [
  "Ready for review",
  "All wrapped up",
  "Your turn!",
  "Standing by",
] as const;

const IDLE_QUIPS = [
  "On break",
  "Zzz…",
  "Recharging",
  "Taking five",
] as const;

function hashKey(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash, 31) + key.charCodeAt(i);
  return hash >>> 0;
}

export function elapsedMinutes(iso: string | null | undefined, now: number): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.floor((now - parsed) / 60_000));
}

export function isCoffeeMoment(status: AgentStatusFilter, room?: string, key = ""): boolean {
  if (status !== "finished") return false;
  if (room !== undefined) return room === "Coffee Bar";
  return hashKey(key) % 2 === 0;
}

export function lobbyPose(
  status: AgentStatusFilter,
  options?: { atDesk?: boolean; room?: string; key?: string; poseHint?: "lying" | "stretching" },
): LabPose {
  if (options?.atDesk) {
    return status === "running" || status === "waiting" || status === "error" ? status : "standing";
  }
  if (status === "idle" || status === "closed") {
    return options?.poseHint === "lying" ? "lying" : "resting";
  }
  if (isCoffeeMoment(status, options?.room, options?.key)) return "drinking";
  if (status === "finished") {
    return options?.poseHint === "stretching" || hashKey(options?.key ?? "") % 2 === 1 ? "stretching" : "standing";
  }
  return "standing";
}

export function lobbyEmote(
  status: AgentStatusFilter,
  options?: { room?: string; hasPending?: boolean; key?: string },
): LabEmoteTile {
  switch (status) {
    case "running":
      return "thinking";
    case "waiting":
      return options?.hasPending === false ? "question" : "alert";
    case "error":
      return "fail";
    case "finished":
      return isCoffeeMoment(status, options?.room, options?.key) ? "readyCup" : "readySpark";
    default:
      return "zzz";
  }
}

export function waitingActivityText(
  pending: readonly PendingPermission[],
  attentionSince: string | null | undefined,
  now: number,
): string {
  const waitMin = elapsedMinutes(attentionSince, now);
  const request = pending[0];
  if (request) {
    if (waitMin >= 10) return `Anyone there? (${waitMin}m) · ${request.name}`;
    if (waitMin >= 3) return `Still waiting (${waitMin}m) · ${request.name}`;
    return `Approve ${request.name}${request.target ? ` · ${request.target}` : ""}`;
  }
  if (waitMin >= 10) return `Hello? Still here (${waitMin}m)`;
  if (waitMin >= 3) return `Waiting on you… (${waitMin}m)`;
  return "Needs your input";
}

export function runningActivityText(
  tailText: string | null | undefined,
  turnStartedAt: string | null | undefined,
  internCount: number,
  now: number,
): string {
  const runMin = elapsedMinutes(turnStartedAt, now);
  const clean = tailText?.replace(/\s+/g, " ").trim();
  if (clean) {
    const tags: string[] = [];
    if (runMin >= 5) tags.push(`${runMin}m`);
    if (internCount > 0) tags.push(`+${internCount}`);
    return tags.length > 0 ? `(${tags.join(" · ")}) ${clean}` : clean;
  }
  if (internCount > 0) return `Team of ${internCount + 1} at work`;
  if (runMin >= 10) return `Deep in the zone (${runMin}m)`;
  if (runMin >= 5) return `Long haul… (${runMin}m)`;
  return "Working…";
}

export function finishedQuip(agentKey: string, now: number, room?: string): string {
  const bucket = Math.floor(now / 120_000);
  const list = isCoffeeMoment("finished", room, agentKey) ? COFFEE_QUIPS : READY_QUIPS;
  return list[(hashKey(agentKey) + bucket) % list.length];
}

export function idleQuip(agentKey: string, lastActivityAt: string | null | undefined, now: number): string {
  const idleMin = elapsedMinutes(lastActivityAt, now);
  if (idleMin >= 60) return "Power nap";
  const bucket = Math.floor(now / 300_000);
  return IDLE_QUIPS[(hashKey(agentKey) + bucket) % IDLE_QUIPS.length];
}

export function describeOfficeMood(
  agents: readonly OfficeMoodAgent[],
  live: AgentLiveMap,
  now: number,
): OfficeMood {
  const errors: OfficeMoodAgent[] = [];
  const waiting: OfficeMoodAgent[] = [];
  const running: OfficeMoodAgent[] = [];
  const finished: OfficeMoodAgent[] = [];
  const idle: OfficeMoodAgent[] = [];
  let internCount = 0;

  for (const agent of agents) {
    const entry = live.get(liveKey(agent.ref.hostId, agent.ref.id));
    internCount += entry?.subagents.length ?? 0;
    if (agent.status === "error") errors.push(agent);
    else if (agent.status === "waiting") waiting.push(agent);
    else if (agent.status === "running") running.push(agent);
    else if (agent.status === "finished") finished.push(agent);
    else if (agent.status === "idle") idle.push(agent);
  }

  const pickOldest = (list: readonly OfficeMoodAgent[]) => {
    let best = list[0];
    let bestTime = Number.POSITIVE_INFINITY;
    for (const item of list) {
      const since = live.get(liveKey(item.ref.hostId, item.ref.id))?.attentionSince;
      const ts = since ? Date.parse(since) : Number.POSITIVE_INFINITY;
      if (!Number.isNaN(ts) && ts < bestTime) {
        bestTime = ts;
        best = item;
      }
    }
    return {
      agent: best,
      minutes: Number.isFinite(bestTime) ? Math.max(0, Math.floor((now - bestTime) / 60_000)) : 0,
    };
  };

  if (errors.length > 0) {
    const { agent } = pickOldest(errors);
    return {
      headline: errors.length === 1 ? "Smoke in the Studio · 1 error" : `Studio is on fire · ${errors.length} errors`,
      tone: "danger",
      icon: "Flame",
      urgentAgent: agent.ref,
      actionLabel: "Check error",
      internCount,
    };
  }

  if (waiting.length > 0) {
    const { agent, minutes } = pickOldest(waiting);
    const headline =
      minutes >= 10
        ? `${waiting.length} waiting · oldest ${minutes}m (getting lonely)`
        : minutes >= 3
          ? `Inbox piling up · ${waiting.length} waiting (${minutes}m)`
          : `Approval bell · ${waiting.length} waiting`;
    return {
      headline,
      tone: "warning",
      icon: "Bell",
      urgentAgent: agent.ref,
      actionLabel: waiting.length > 1 ? "Answer oldest" : "Answer bell",
      internCount,
    };
  }

  if (running.length > 0) {
    const headline =
      internCount > 0
        ? `All hands on deck · ${running.length} running + ${internCount} ${internCount === 1 ? "intern" : "interns"}`
        : running.length >= 4
          ? `Full sprint in Studio · ${running.length} shipping`
          : `Heads down · ${running.length} coding`;
    return {
      headline,
      tone: "accent",
      icon: "Zap",
      urgentAgent: null,
      actionLabel: null,
      internCount,
    };
  }

  if (finished.length > 0) {
    return {
      headline: `Coffee bar's busy · ${finished.length} ready for review`,
      tone: "success",
      icon: "Coffee",
      urgentAgent: finished[0].ref,
      actionLabel: "Review",
      internCount,
    };
  }

  if (idle.length > 0) {
    return {
      headline: "Quiet floor · everyone's napping",
      tone: "muted",
      icon: "Moon",
      urgentAgent: null,
      actionLabel: null,
      internCount,
    };
  }

  return {
    headline: "Lights off · empty floor",
    tone: "muted",
    icon: "Moon",
    urgentAgent: null,
    actionLabel: null,
    internCount,
  };
}
