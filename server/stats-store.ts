import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { allowRulesRpc, statsRpc, type StatsSummary } from "../shared/stats";
import { unlistedSessionsRpc } from "../shared/unlisted";
import { createMissIndex, type CacheMiss } from "./cache-misses";
import { answeredApprovals, matchCommands, suggestRules, type AnsweredApproval, type ApprovalRecord, type BashCall } from "./allow-rules";
import { createSessionFinder, type FoundSession } from "./unlisted-sessions";

/**
 * Stats for the plugin's own host. Only names, IDs, statuses and times are kept (never tool input, output
 * or prompt text). Turns and approvals are recorded from hooks, so they start when this runs first;
 * prompts and tool calls are read back from every stored timeline.
 */

type Usage = { inputTokens?: number; cachedInputTokens?: number; outputTokens?: number; totalCostUsd?: number };
/**
 * `usage` tokens are the turn's own; `totalCostUsd` is the session's running total, which restarts
 * when the agent's runtime does. Codex counts cached tokens inside `inputTokens`, Claude does not.
 */
type TurnRecord = {
  agentId: string;
  turnId: string;
  endedAt: string;
  provider: string;
  model: string | null;
  outcome: string;
  usage?: Usage;
  /** This turn's own cost: the session total's rise since the turn began. */
  costUsd?: number;
};
/** [timestamp, tool name, status, skill name] */
type ToolRow = [string, string, string, string | null];
type AgentIndex = { updatedAt: string; prompts: string[]; tools: ToolRow[] };
/** From the plugin SDK: a git install resolves only declared packages, and @getpaseo/client is not one. */
type PaseoApi = PluginHandlerContext["paseo"];
type AgentMeta = StatsSummary["agents"][number] & { lastUserMessageAt: string | null };

const DATA_DIR = join(process.env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "grid-view");
const INDEX_DIR = join(DATA_DIR, "timeline-index");
const TURNS_FILE = join(DATA_DIR, "turns.jsonl");
const APPROVALS_FILE = join(DATA_DIR, "approvals.jsonl");
const MISSES_FILE = join(DATA_DIR, "cache-misses.json");
const META_FILE = join(DATA_DIR, "meta.json");
const PROJECTS_FILE = join(DATA_DIR, "session-projects.json");
const TOP = 10;
const MIN_CALLS_FOR_FAILURE_RATE = 5;

/** Paseo's own sidebar and progress bookkeeping, hidden from the MCP list by default. */
const INTERNAL_TOOL = /^(follow|progress|paseo_progress)_?/;

/** Claude names MCP tools `mcp__server__tool`, Codex `server.tool`. Other names are not MCP. */
export function mcpParts(name: string): { server: string; tool: string } | null {
  if (name.startsWith("mcp__")) {
    const [server, ...rest] = name.slice(5).split("__");
    return server && rest.length ? { server, tool: rest.join("__") } : null;
  }
  const dotted = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_]+)$/.exec(name);
  if (!dotted || /^(js|ts|py|sh|json|md)$/.test(dotted[2]!)) return null;
  return { server: dotted[1]!, tool: dotted[2]! };
}

async function readJsonLines<T>(file: string): Promise<T[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return [];
  }
  const rows: T[] = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    try {
      rows.push(JSON.parse(line) as T);
    } catch {
      // A torn last line from a crash costs that one record.
    }
  }
  return rows;
}

async function append(file: string, value: unknown): Promise<void> {
  try {
    await appendFile(file, `${JSON.stringify(value)}\n`);
  } catch (error) {
    console.error(`[grid-view] stats write failed: ${String(error)}`);
  }
}

function skillName(item: { name: string; detail?: unknown }): string | null {
  if (item.name !== "Skill") return null;
  const detail = item.detail as { type?: string; label?: string; input?: { skill?: unknown } } | undefined;
  if (detail?.type === "plain_text" && detail.label) return detail.label;
  return typeof detail?.input?.skill === "string" ? detail.input.skill : null;
}

/** Reads an agent's whole stored timeline. */
async function readEntries(paseo: PaseoApi, agentId: string) {
  const timeline = paseo.agents.ref(agentId).timeline;
  let page = await timeline.refetch({ direction: "tail", limit: 0 });
  const pages = [page];
  // `limit: 0` should return every row; page back anyway in case a window caps it.
  for (let guard = 0; page.hasOlder && page.startCursor && guard < 200; guard++) {
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: 500 });
    pages.push(page);
  }
  return pages.flatMap(({ entries }) => entries);
}

/** Prompt times and tool rows for the index. */
async function readTimeline(paseo: PaseoApi, agentId: string): Promise<Omit<AgentIndex, "updatedAt">> {
  const prompts: string[] = [];
  const tools: ToolRow[] = [];
  for (const entry of await readEntries(paseo, agentId)) {
    const item = entry.item as { type: string; name?: string; status?: string; detail?: unknown };
    if (item.type === "user_message") prompts.push(entry.timestamp);
    else if (item.type === "tool_call" && item.name) {
      tools.push([entry.timestamp, item.name, item.status ?? "completed", skillName({ name: item.name, detail: item.detail })]);
    }
  }
  return { prompts, tools };
}

/** Bash calls with their commands, for allow rule suggestions. Held in memory only. */
async function readBashCalls(paseo: PaseoApi, agentId: string): Promise<BashCall[]> {
  const calls: BashCall[] = [];
  for (const entry of await readEntries(paseo, agentId)) {
    const item = entry.item as { type: string; name?: string; callId?: string; detail?: { command?: unknown } };
    if (item.type !== "tool_call" || item.name !== "Bash" || !item.callId || typeof item.detail?.command !== "string") continue;
    calls.push({ callId: item.callId, at: entry.timestamp, command: item.detail.command });
  }
  return calls;
}

export function registerStats(server: PluginServerContext) {
  const index = new Map<string, AgentIndex>();
  const meta = new Map<string, AgentMeta>();
  let recordingSince: string | null = null;
  const misses = createMissIndex(MISSES_FILE);
  const findSessions = createSessionFinder(PROJECTS_FILE);
  const pending = new Set<string>();
  /** Agents never read before; the screen refreshes until these are done. */
  const firstTime = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();
  let stopped = false;

  const ready = (async () => {
    await mkdir(INDEX_DIR, { recursive: true });
    try {
      recordingSince = (JSON.parse(await readFile(META_FILE, "utf8")) as { recordingSince: string }).recordingSince;
    } catch {
      recordingSince = new Date().toISOString();
      await writeFile(META_FILE, JSON.stringify({ recordingSince }));
    }
    for (const file of await readdir(INDEX_DIR)) {
      if (!file.endsWith(".json")) continue;
      try {
        index.set(file.slice(0, -5), JSON.parse(await readFile(join(INDEX_DIR, file), "utf8")) as AgentIndex);
      } catch {
        // A broken index file is rebuilt on the next pass.
      }
    }
  })();

  /** Re-reads one agent's timeline, one agent at a time so a backfill never floods the daemon. */
  const reindex = (paseo: PaseoApi, agentId: string, updatedAt: string) => {
    if (pending.has(agentId)) return;
    pending.add(agentId);
    if (!index.has(agentId)) firstTime.add(agentId);
    queue = queue.then(async () => {
      try {
        if (stopped) return;
        const read = await readTimeline(paseo, agentId);
        const entry: AgentIndex = { updatedAt, ...read };
        index.set(agentId, entry);
        const file = join(INDEX_DIR, `${agentId}.json`);
        await writeFile(`${file}.tmp`, JSON.stringify(entry));
        await rename(`${file}.tmp`, file);
      } catch (error) {
        console.error(`[grid-view] stats index ${agentId} failed: ${String(error)}`);
        // Not retried until the agent changes again; the empty entry is not saved.
        if (!index.has(agentId)) index.set(agentId, { updatedAt, prompts: [], tools: [] });
      } finally {
        pending.delete(agentId);
        firstTime.delete(agentId);
      }
    });
  };

  const setMeta = (agent: FoundSession["agent"], projectKey: string, projectName: string) =>
    meta.set(agent.id, {
      agentId: agent.id,
      title: agent.title,
      provider: agent.provider,
      model: agent.model,
      projectKey,
      projectName,
      lastUserMessageAt: agent.lastUserMessageAt,
    });

  /** Reads every agent on this host, archived and background included, and queues changed ones. */
  const sync = async (paseo: PaseoApi) => {
    await ready;
    const { listed, unlisted } = await findSessions(paseo, index.keys());
    for (const { agent, project } of listed) {
      setMeta(agent, project?.projectKey ?? agent.cwd, project?.projectName ?? agent.cwd.split("/").pop() ?? agent.cwd);
      if (index.get(agent.id)?.updatedAt !== agent.updatedAt) reindex(paseo, agent.id, agent.updatedAt);
    }
    for (const { agent, project } of unlisted) {
      setMeta(agent, project.key, project.name);
      // Archived with its project, which moved `updatedAt` but added nothing to the timeline.
      if (!index.has(agent.id)) reindex(paseo, agent.id, agent.updatedAt);
    }
    await misses.sync([...listed, ...unlisted].map(({ agent }) => agent));
  };

  /** Session cost totals when each turn began, keyed by agent and turn. */
  const costAtStart = new Map<string, Promise<number | undefined>>();
  const removers = [
    server.addHook("agent.turn.before", async ({ agent, turnId }, { paseo }) => {
      if (!turnId) return;
      costAtStart.set(
        `${agent.id}:${turnId}`,
        paseo.agents
          .ref(agent.id)
          .refresh()
          .then((refreshed) => refreshed?.agent.lastUsage?.totalCostUsd)
          .catch(() => undefined),
      );
      // Turns that never end (a daemon restart) must not pile up.
      if (costAtStart.size > 500) costAtStart.delete(costAtStart.keys().next().value!);
    }),
    server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo }) => {
      if (!turnId) return;
      await ready;
      const endedAt = new Date().toISOString();
      let usage: Usage | undefined;
      let model: string | null = null;
      let updatedAt = endedAt;
      try {
        const refreshed = await paseo.agents.ref(agent.id).refresh();
        // After a failed or canceled turn, lastUsage can still be the previous turn's.
        if (outcome.kind === "completed") usage = refreshed?.agent.lastUsage ?? undefined;
        model = refreshed?.agent.model ?? null;
        updatedAt = refreshed?.agent.updatedAt ?? endedAt;
      } catch {
        // A missed reading costs this turn's figures, never the record.
      }
      const startKey = `${agent.id}:${turnId}`;
      const before = await costAtStart.get(startKey);
      costAtStart.delete(startKey);
      const after = usage?.totalCostUsd;
      // A total lower than at the start means a new runtime restarted the count.
      const costUsd = after === undefined || before === undefined ? undefined : after >= before ? after - before : after;
      const record: TurnRecord = {
        agentId: agent.id,
        turnId,
        endedAt,
        provider: agent.provider,
        model,
        outcome: outcome.kind,
        ...(usage ? { usage } : {}),
        ...(costUsd !== undefined ? { costUsd } : {}),
      };
      await append(TURNS_FILE, record);
      reindex(paseo, agent.id, updatedAt);
    }),
    server.addHook("agent.permission.before", async ({ agent, request }) => {
      await ready;
      const toolUseId = request.metadata?.toolUseId;
      const record: ApprovalRecord = {
        t: "req",
        agentId: agent.id,
        id: request.id,
        at: new Date().toISOString(),
        name: request.name,
        kind: request.kind,
        ...(typeof toolUseId === "string" ? { toolUseId } : {}),
      };
      await append(APPROVALS_FILE, record);
    }),
    server.addHook("agent.permission.after", async ({ requestId, resolution }) => {
      await ready;
      const record: ApprovalRecord = { t: "res", id: requestId, at: new Date().toISOString(), behavior: resolution.behavior };
      await append(APPROVALS_FILE, record);
    }),
  ];

  server.handle(statsRpc, async ({ days, utcOffsetMinutes }, { paseo }) => {
    await sync(paseo);
    const [turns, approvals] = await Promise.all([
      readJsonLines<TurnRecord>(TURNS_FILE),
      readJsonLines<ApprovalRecord>(APPROVALS_FILE),
    ]);
    return summarize({ days, utcOffsetMinutes, index, meta, turns, approvals, misses: misses.all(), recordingSince, indexing: Math.max(firstTime.size, misses.unread()) });
  });

  server.handle(unlistedSessionsRpc, async (_input, { paseo }) => {
    await ready;
    const { unlisted } = await findSessions(paseo, index.keys());
    return {
      sessions: unlisted.map(({ agent, project }) => ({
        agent: {
          id: agent.id,
          title: agent.title,
          provider: agent.provider,
          model: agent.model,
          cwd: agent.cwd,
          workspaceId: agent.workspaceId ?? null,
          status: agent.status,
          labels: agent.labels,
          createdAt: agent.createdAt,
          lastUserMessageAt: agent.lastUserMessageAt,
          archivedAt: agent.archivedAt ?? null,
          background: agent.background ?? false,
        },
        project: { projectName: project.name, workspaceName: project.workspace },
      })),
    };
  });

  /** Approved and denied commands by request, read from saved timelines and never written to disk. */
  const commands = new Map<string, string>();
  server.handle(allowRulesRpc, async (_input, { paseo }) => {
    await ready;
    const approvals = answeredApprovals(await readJsonLines<ApprovalRecord>(APPROVALS_FILE));
    const unread = new Map<string, AnsweredApproval[]>();
    for (const approval of approvals) {
      if (approval.name !== "Bash" || commands.has(approval.id)) continue;
      unread.set(approval.agentId, [...(unread.get(approval.agentId) ?? []), approval]);
    }
    // Shares the index queue, so only one timeline is read at a time.
    for (const [agentId, requests] of unread) {
      queue = queue.then(async () => {
        if (stopped || requests.every(({ id }) => commands.has(id))) return;
        try {
          for (const [id, command] of matchCommands(requests, await readBashCalls(paseo, agentId))) commands.set(id, command);
        } catch (error) {
          console.error(`[grid-view] approved commands of ${agentId} not read: ${String(error)}`);
        }
      });
    }
    if (unread.size) await queue;
    return { rules: suggestRules(approvals, commands) };
  });

  return () => {
    stopped = true;
    misses.stop();
    for (const remove of removers) remove();
  };
}


const HEAVY_SESSIONS = 8;
const MIN_TURNS_FOR_OUTCOMES = 5;

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function summarize(input: {
  days: number;
  utcOffsetMinutes: number;
  index: Map<string, AgentIndex>;
  meta: Map<string, AgentMeta>;
  turns: TurnRecord[];
  approvals: ApprovalRecord[];
  misses: Iterable<{ agentId: string; miss: CacheMiss }>;
  recordingSince: string | null;
  indexing: number;
}): StatsSummary {
  const { days, utcOffsetMinutes, index, meta, turns, approvals } = input;
  const offsetMs = utcOffsetMinutes * 60_000;
  const dayOf = (iso: string) => new Date(Date.parse(iso) + offsetMs).toISOString().slice(0, 10);
  const shift = (date: string, by: number) => new Date(Date.parse(date) + by * 86_400_000).toISOString().slice(0, 10);
  const today = dayOf(new Date().toISOString());
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) dates.push(shift(today, -i));
  const start = dates[0]!;
  // The equally long period just before, for the change shown beside each total.
  const prevStart = shift(start, -days);
  const prevEnd = shift(start, -1);
  const inRange = (iso: string) => {
    const day = dayOf(iso);
    return day >= start && day <= today;
  };
  const inPrev = (iso: string) => {
    const day = dayOf(iso);
    return day >= prevStart && day <= prevEnd;
  };
  const projectOf = (agentId: string) => meta.get(agentId)?.projectKey ?? "unknown";

  type DayRow = {
    prompts: number;
    tokens: number;
    costUsd: number;
    projects: Map<string, { prompts: number; tokens: number; costUsd: number }>;
    sessions: Map<string, { prompts: number; tokens: number }>;
  };
  const dayMap = new Map<string, DayRow>(dates.map((date) => [date, { prompts: 0, tokens: 0, costUsd: 0, projects: new Map(), sessions: new Map() }]));
  const dayProject = (day: DayRow, key: string) => {
    let row = day.projects.get(key);
    if (!row) day.projects.set(key, (row = { prompts: 0, tokens: 0, costUsd: 0 }));
    return row;
  };
  const daySession = (day: DayRow, agentId: string) => {
    let row = day.sessions.get(agentId);
    if (!row) day.sessions.set(agentId, (row = { prompts: 0, tokens: 0 }));
    return row;
  };
  const sessions = new Set<string>();
  const prevSessions = new Set<string>();
  const models = new Map<string, { provider: string; model: string | null; prompts: number }>();
  const skills = new Map<string, number>();
  const mcp = new Map<string, Map<string, number>>();
  const tools = new Map<string, { calls: number; failed: number }>();
  const projects = new Map<string, { sessions: Set<string>; tokens: number; costUsd: number }>();
  const project = (key: string) => {
    let row = projects.get(key);
    if (!row) projects.set(key, (row = { sessions: new Set(), tokens: 0, costUsd: 0 }));
    return row;
  };
  let prompts = 0;
  let prevPrompts = 0;
  let earliestPrompt: string | null = null;

  for (const [agentId, entry] of index) {
    const info = meta.get(agentId);
    // Older agents may have no stored timeline; count the session on its last prompt's day.
    const last = info?.lastUserMessageAt;
    if (!entry.prompts.length && !entry.tools.length && last && inRange(last)) {
      daySession(dayMap.get(dayOf(last))!, agentId);
      sessions.add(agentId);
      project(projectOf(agentId)).sessions.add(agentId);
    }
    for (const at of entry.prompts) {
      if (earliestPrompt === null || at < earliestPrompt) earliestPrompt = at;
      if (inPrev(at)) {
        prevPrompts++;
        prevSessions.add(agentId);
      }
      if (!inRange(at)) continue;
      const day = dayMap.get(dayOf(at))!;
      prompts++;
      day.prompts++;
      const key = projectOf(agentId);
      dayProject(day, key).prompts++;
      daySession(day, agentId).prompts++;
      sessions.add(agentId);
      project(key).sessions.add(agentId);
      const modelKey = `${info?.provider ?? "unknown"}\u0000${info?.model ?? ""}`;
      const model = models.get(modelKey) ?? { provider: info?.provider ?? "unknown", model: info?.model ?? null, prompts: 0 };
      model.prompts++;
      models.set(modelKey, model);
    }
    for (const [at, name, status, skill] of entry.tools) {
      if (!inRange(at) || status === "running") continue;
      // A refused Skill call (e.g. a user-only skill) is not a use of that skill.
      if (skill && status === "completed") skills.set(skill, (skills.get(skill) ?? 0) + 1);
      const parts = mcpParts(name);
      if (parts) {
        const serverTools = mcp.get(parts.server) ?? new Map<string, number>();
        serverTools.set(parts.tool, (serverTools.get(parts.tool) ?? 0) + 1);
        mcp.set(parts.server, serverTools);
      }
      const label = parts ? `${parts.server}/${parts.tool}` : name;
      const tool = tools.get(label) ?? { calls: 0, failed: 0 };
      tool.calls++;
      if (status === "failed" || status === "canceled") tool.failed++;
      tools.set(label, tool);
    }
  }

  // Without a start reading, a turn's cost is the rise since the same agent's previous record.
  // An agent's first such record has no baseline, so it gets no cost rather than the session's.
  const lastCost = new Map<string, number>();
  const turnCost = new Map<TurnRecord, number>();
  for (const turn of [...turns].sort((a, b) => a.endedAt.localeCompare(b.endedAt))) {
    const total = turn.usage?.totalCostUsd;
    const previous = lastCost.get(turn.agentId);
    if (turn.costUsd !== undefined) turnCost.set(turn, turn.costUsd);
    else if (typeof total === "number" && previous !== undefined) turnCost.set(turn, total >= previous ? total - previous : total);
    if (typeof total === "number") lastCost.set(turn.agentId, total);
  }
  /** Fresh input, cached input and output for one turn; Codex counts cached tokens inside input. */
  const tokensOf = (turn: TurnRecord) => {
    const usage = turn.usage ?? {};
    const cached = usage.cachedInputTokens ?? 0;
    const fresh = Math.max(0, (usage.inputTokens ?? 0) - (turn.provider === "codex" ? cached : 0));
    return { fresh, cached, output: usage.outputTokens ?? 0, total: fresh + cached + (usage.outputTokens ?? 0) };
  };

  const totals = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, costUsd: 0, costTurns: 0, turns: 0 };
  const prev = { tokens: 0, fresh: 0, cached: 0, costUsd: 0 };
  const heavy = new Map<string, { prompts: number; tokens: number; costUsd: number; fresh: number; cached: number }>();
  const outcomeCount = { completed: 0, canceled: 0, failed: 0 };
  const outcomeByModel = new Map<string, { provider: string; model: string | null; completed: number; canceled: number; failed: number }>();
  const modelUsage = new Map<string, { provider: string; model: string | null; turns: number; tokens: number; costUsd: number }>();
  for (const turn of turns) {
    const t = tokensOf(turn);
    const cost = turnCost.get(turn);
    if (inPrev(turn.endedAt)) {
      prev.tokens += t.total;
      prev.fresh += t.fresh;
      prev.cached += t.cached;
      prev.costUsd += cost ?? 0;
      prevSessions.add(turn.agentId);
    }
    if (!inRange(turn.endedAt)) continue;
    totals.turns++;
    totals.inputTokens += t.fresh;
    totals.cachedInputTokens += t.cached;
    totals.outputTokens += t.output;
    if (cost !== undefined) {
      totals.costUsd += cost;
      totals.costTurns++;
    }
    sessions.add(turn.agentId);
    const key = projectOf(turn.agentId);
    const row = project(key);
    row.sessions.add(turn.agentId);
    row.tokens += t.total;
    row.costUsd += cost ?? 0;
    const day = dayMap.get(dayOf(turn.endedAt))!;
    day.tokens += t.total;
    day.costUsd += cost ?? 0;
    const dp = dayProject(day, key);
    dp.tokens += t.total;
    dp.costUsd += cost ?? 0;
    daySession(day, turn.agentId).tokens += t.total;
    const h = heavy.get(turn.agentId) ?? { prompts: 0, tokens: 0, costUsd: 0, fresh: 0, cached: 0 };
    h.tokens += t.total;
    h.costUsd += cost ?? 0;
    h.fresh += t.fresh;
    h.cached += t.cached;
    heavy.set(turn.agentId, h);
    // The model the turn ran on, not the session's model now.
    const modelKey = `${turn.provider}\u0000${turn.model ?? ""}`;
    const usage = modelUsage.get(modelKey) ?? { provider: turn.provider, model: turn.model, turns: 0, tokens: 0, costUsd: 0 };
    usage.turns++;
    usage.tokens += t.total;
    usage.costUsd += cost ?? 0;
    modelUsage.set(modelKey, usage);
    if (turn.outcome === "completed" || turn.outcome === "canceled" || turn.outcome === "failed") {
      outcomeCount[turn.outcome]++;
      const byModel = outcomeByModel.get(modelKey) ?? { provider: turn.provider, model: turn.model, completed: 0, canceled: 0, failed: 0 };
      byModel[turn.outcome]++;
      outcomeByModel.set(modelKey, byModel);
    }
  }
  for (const [agentId, h] of heavy) {
    for (const day of dayMap.values()) h.prompts += day.sessions.get(agentId)?.prompts ?? 0;
  }

  // Pair each approval request with its answer; requests still open are left out.
  const requested = new Map<string, Extract<ApprovalRecord, { t: "req" }>>();
  let approvalCount = 0;
  let approvalWaitMs = 0;
  let prevApprovalWaitMs = 0;
  const byTool = new Map<string, { name: string; kind: string; waits: number[]; allowed: number; denied: number }>();
  for (const row of approvals) {
    if (row.t === "req") {
      requested.set(row.id, row);
      continue;
    }
    const req = requested.get(row.id);
    requested.delete(row.id);
    if (!req) continue;
    const wait = Math.max(0, Date.parse(row.at) - Date.parse(req.at));
    if (inPrev(req.at)) prevApprovalWaitMs += wait;
    if (!inRange(req.at)) continue;
    approvalCount++;
    approvalWaitMs += wait;
    const name = req.name ?? "unclassified";
    const kind = req.kind ?? "unknown";
    const key = `${kind}\u0000${name}`;
    const tool = byTool.get(key) ?? { name, kind, waits: [], allowed: 0, denied: 0 };
    tool.waits.push(wait);
    if (row.behavior === "allow") tool.allowed++;
    else if (row.behavior === "deny") tool.denied++;
    byTool.set(key, tool);
  }

  const missed = { count: 0, tokens: 0, idle: [] as number[] };
  let prevMissed = 0;
  const missedByProject = new Map<string, { count: number; tokens: number }>();
  const missedAgents = new Set<string>();
  for (const { agentId, miss } of input.misses) {
    if (inPrev(miss.at)) prevMissed += miss.tokens;
    if (!inRange(miss.at)) continue;
    missed.count++;
    missed.tokens += miss.tokens;
    missed.idle.push(miss.idleMs);
    missedAgents.add(agentId);
    const row = missedByProject.get(projectOf(agentId)) ?? { count: 0, tokens: 0 };
    row.count++;
    row.tokens += miss.tokens;
    missedByProject.set(projectOf(agentId), row);
  }

  // A change is shown only when the earlier period was fully covered by the data behind it.
  const timelineComparable = earliestPrompt !== null && dayOf(earliestPrompt) <= prevStart;
  const hooksComparable = input.recordingSince !== null && dayOf(input.recordingSince) <= prevStart;

  const listedAgents = new Set<string>([...sessions, ...missedAgents]);
  for (const day of dayMap.values()) for (const agentId of day.sessions.keys()) listedAgents.add(agentId);
  const heavySessions = [...heavy]
    .map(([agentId, h]) => ({ agentId, prompts: h.prompts, tokens: h.tokens, costUsd: h.costUsd, inputTokens: h.fresh, cachedInputTokens: h.cached }))
    .filter((row) => row.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, HEAVY_SESSIONS);
  for (const row of heavySessions) listedAgents.add(row.agentId);

  return {
    recordingSince: input.recordingSince,
    indexing: input.indexing,
    totals: {
      sessions: sessions.size,
      prompts,
      approvals: approvalCount,
      approvalWaitMs: Math.round(approvalWaitMs),
      ...totals,
      previous: {
        sessions: timelineComparable ? prevSessions.size : null,
        prompts: timelineComparable ? prevPrompts : null,
        tokens: hooksComparable ? prev.tokens : null,
        costUsd: hooksComparable ? prev.costUsd : null,
        approvalWaitMs: hooksComparable ? Math.round(prevApprovalWaitMs) : null,
        cacheHit: hooksComparable && prev.fresh + prev.cached > 0 ? prev.cached / (prev.fresh + prev.cached) : null,
      },
    },
    days: dates.map((date) => {
      const day = dayMap.get(date)!;
      return {
        date,
        prompts: day.prompts,
        tokens: day.tokens,
        costUsd: day.costUsd,
        projects: [...day.projects].map(([key, p]) => ({ key, ...p })).sort((a, b) => b.prompts - a.prompts || b.tokens - a.tokens),
        sessions: [...day.sessions]
          .map(([agentId, s]) => ({ agentId, ...s }))
          .sort((a, b) => b.prompts - a.prompts || b.tokens - a.tokens),
      };
    }),
    agents: [...listedAgents].map((agentId) => {
      const info = meta.get(agentId);
      if (!info) return { agentId, title: null, provider: "unknown", model: null, projectKey: "unknown", projectName: "unknown" };
      const { lastUserMessageAt: _, ...agent } = info;
      return agent;
    }),
    skills: [...skills].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count).slice(0, TOP * 3),
    mcp: [...mcp].map(([serverName, serverTools]) => ({
      server: serverName,
      tools: [...serverTools]
        .map(([tool, n]) => ({ tool, count: n, internal: serverName === "paseo" && INTERNAL_TOOL.test(tool) }))
        .sort((a, b) => b.count - a.count),
    })),
    toolFailures: [...tools]
      .filter(([, t]) => t.calls >= MIN_CALLS_FOR_FAILURE_RATE && t.failed > 0)
      .map(([name, t]) => ({ name, ...t }))
      .sort((a, b) => b.failed / b.calls - a.failed / a.calls || b.failed - a.failed)
      .slice(0, TOP),
    models: [...models.values()].sort((a, b) => b.prompts - a.prompts),
    modelUsage: [...modelUsage.values()].sort((a, b) => b.tokens - a.tokens),
    projects: [...projects]
      .map(([key, row]) => ({
        key,
        name: [...meta.values()].find((m) => m.projectKey === key)?.projectName ?? key,
        sessions: row.sessions.size,
        tokens: row.tokens,
        costUsd: row.costUsd,
      }))
      .filter((row) => row.sessions > 0 || row.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions),
    heavySessions,
    cacheMisses: {
      count: missed.count,
      tokens: missed.tokens,
      medianIdleMs: Math.round(median(missed.idle)),
      previousTokens: timelineComparable ? prevMissed : null,
      projects: [...missedByProject].map(([key, row]) => ({ key, ...row })).sort((a, b) => b.tokens - a.tokens).slice(0, TOP),
    },
    outcomes: {
      ...outcomeCount,
      byModel: [...outcomeByModel.values()]
        .filter((m) => m.completed + m.canceled + m.failed >= MIN_TURNS_FOR_OUTCOMES)
        .sort((a, b) => b.completed + b.canceled + b.failed - (a.completed + a.canceled + a.failed)),
    },
    approvalsByTool: [...byTool.values()]
      .map((t) => ({
        name: t.name,
        kind: t.kind,
        count: t.waits.length,
        waitMs: Math.round(t.waits.reduce((a, b) => a + b, 0)),
        medianMs: Math.round(median(t.waits)),
        allowed: t.allowed,
        denied: t.denied,
      }))
      .sort((a, b) => b.waitMs - a.waitMs)
      .slice(0, TOP),
  };
}
