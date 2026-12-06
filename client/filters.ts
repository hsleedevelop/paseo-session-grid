import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import { liveKey, type AgentLiveMap } from "./use-host-agents";

export type StatusFilter = "waiting" | "running" | "finished" | "error" | "idle" | "closed" | "terminal";
export type AgentStatusFilter = Exclude<StatusFilter, "terminal">;
export type RadioStatus = Exclude<AgentStatusFilter, "idle" | "closed">;
export type Density = "simple" | "standard" | "detailed";

/** Idle and Closed are separate toggles alongside the status radio. */
export const STATUS_FILTERS: readonly RadioStatus[] = ["waiting", "running", "finished", "error"];

/** Idle and Closed can each be added to any selection, including All (null). */
export function statusVisible(
  selected: RadioStatus | null,
  toggles: { showIdle: boolean; showClosed: boolean },
  status: AgentStatusFilter,
): boolean {
  if (status === "idle") return toggles.showIdle;
  if (status === "closed") return toggles.showClosed;
  return selected === null || selected === status;
}

export type KindFilter = "chat" | "terminal";
export type SessionFilter = "main" | "sub";
export type SortKey = "status" | "recent" | "created" | "name";

export const KIND_LABEL: Record<KindFilter, string> = { chat: "Chat", terminal: "Terminal" };
export const SESSION_LABEL: Record<SessionFilter, string> = { main: "Main", sub: "Sub" };
export const SORT_KEYS: readonly SortKey[] = ["status", "recent", "created", "name"];
export const SORT_LABEL: Record<SortKey, string> = {
  status: "Status",
  recent: "Recent",
  created: "Created",
  name: "Name",
};
export const DENSITIES: readonly Density[] = ["simple", "standard", "detailed"];

export const STATUS_LABEL: Record<StatusFilter, string> = {
  waiting: "Waiting",
  running: "Running",
  finished: "Finished",
  error: "Error",
  idle: "Idle",
  closed: "Closed",
  terminal: "Terminal",
};

export const DENSITY_LABEL: Record<Density, string> = {
  simple: "Simple",
  standard: "Standard",
  detailed: "Detailed",
};

/** User-facing sessions, including closed conversations that still need attention. */
export function isGridAgent(agent: PluginAgentSnapshot, includeClosed = false): boolean {
  return !agent.background && (
    includeClosed ||
    agent.status !== "closed" ||
    agent.requiresAttention ||
    agent.attentionReason === "permission" ||
    agent.attentionReason === "error"
  );
}

/**
 * Snapshot attention survives runtime shutdown. Live approvals and subagents only apply while
 * the runtime is open. Finished is a completed turn the user has not opened yet.
 */
export function agentStatusFilter(agent: PluginAgentSnapshot, live: AgentLiveMap): AgentStatusFilter {
  const active = agent.status === "closed" ? undefined : live.get(liveKey(agent.hostId, agent.id));
  const pending = active?.pending.length ?? 0;
  if (pending > 0 || agent.attentionReason === "permission") return "waiting";
  if (agent.status === "error" || agent.attentionReason === "error") return "error";
  // A finished parent turn can wait for a reply while provider subagents keep working.
  if (agent.status === "idle" && active?.awaitingReplySince) return "waiting";
  // An agent waiting on its provider subagents is still working, as other Paseo boards show it.
  const subagents = active?.subagents.length ?? 0;
  if (agent.status === "running" || agent.status === "initializing" || subagents > 0) return "running";
  if (agent.requiresAttention) return "finished";
  return agent.status === "closed" ? "closed" : "idle";
}

/** Status sort order; terminals without a status sort between Idle and Closed. */
export const STATUS_RANK: Record<AgentStatusFilter, number> = { waiting: 0, error: 1, running: 2, finished: 3, idle: 4, closed: 6 };
export const NO_STATUS_RANK = 5;
const ORDER = STATUS_RANK;

const byRecent = (left: PluginAgentSnapshot, right: PluginAgentSnapshot) =>
  right.lastActivityAt.localeCompare(left.lastActivityAt);

/**
 * Status: waiting, errors, running, finished, idle, closed, most recent first within each.
 * Recent: last activity. Created: newest first. Name: title, A to Z.
 */
export function compareAgents(sort: SortKey, live: AgentLiveMap) {
  return (left: PluginAgentSnapshot, right: PluginAgentSnapshot): number => {
    switch (sort) {
      case "recent":
        return byRecent(left, right);
      case "created":
        return right.createdAt.localeCompare(left.createdAt);
      case "name":
        return (left.title ?? "").localeCompare(right.title ?? "") || byRecent(left, right);
      default:
        return ORDER[agentStatusFilter(left, live)] - ORDER[agentStatusFilter(right, live)] || byRecent(left, right);
    }
  };
}

/** A subagent or side question opened from another agent. */
export function isSubSession(agent: PluginAgentSnapshot): boolean {
  return agent.parentAgentId !== null;
}

/** Case-insensitive match of every whitespace-separated word against any of the fields. */
export function matchesQuery(query: string, fields: readonly (string | null | undefined)[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fields.filter(Boolean).join("\n").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function elapsed(iso: string | null, now: number): string {
  if (!iso) return "";
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.floor(seconds / 86_400)}d`;
}

export function clockTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
