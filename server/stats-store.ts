import type { PluginHandlerContext, PluginServerContext } from "@getpaseo/plugin/server";
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { statsRpc, type StatsSummary } from "../shared/stats";

/**
 * Stats for the plugin's own host. Only names, statuses and times are kept (never tool input, output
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
type ApprovalRecord = { t: "req"; agentId: string; id: string; at: string } | { t: "res"; id: string; at: string };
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
const META_FILE = join(DATA_DIR, "meta.json");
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

/** Reads an agent's whole stored timeline into prompt times and tool rows. */
async function readTimeline(paseo: PaseoApi, agentId: string): Promise<Omit<AgentIndex, "updatedAt">> {
  const timeline = paseo.agents.ref(agentId).timeline;
  const prompts: string[] = [];
  const tools: ToolRow[] = [];
  let page = await timeline.refetch({ direction: "tail", limit: 0 });
  const pages = [page];
  // `limit: 0` should return every row; page back anyway in case a window caps it.
  for (let guard = 0; page.hasOlder && page.startCursor && guard < 200; guard++) {
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: 500 });
    pages.push(page);
  }
  for (const { entries } of pages) {
    for (const entry of entries) {
      const item = entry.item as { type: string; name?: string; status?: string; detail?: unknown };
      if (item.type === "user_message") prompts.push(entry.timestamp);
      else if (item.type === "tool_call" && item.name) {
        tools.push([entry.timestamp, item.name, item.status ?? "completed", skillName({ name: item.name, detail: item.detail })]);
      }
    }
  }
  return { prompts, tools };
}

export function registerStats(server: PluginServerContext) {
  const index = new Map<string, AgentIndex>();
  const meta = new Map<string, AgentMeta>();
  let recordingSince: string | null = null;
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

  /** Lists every agent on this host, archived and background included, and queues changed ones. */
  const sync = async (paseo: PaseoApi) => {
    await ready;
    let cursor: string | undefined;
    for (let guard = 0; guard < 100; guard++) {
      const result = await paseo.agents.list({
        filter: { includeArchived: true, includeBackground: true },
        includeBackground: true,
        page: { limit: 200, ...(cursor ? { cursor } : {}) },
      });
      for (const { agent, project } of result.entries) {
        meta.set(agent.id, {
          agentId: agent.id,
          title: agent.title,
          provider: agent.provider,
          model: agent.model,
          projectKey: project?.projectKey ?? agent.cwd,
          projectName: project?.projectName ?? agent.cwd.split("/").pop() ?? agent.cwd,
          lastUserMessageAt: agent.lastUserMessageAt,
        });
        if (index.get(agent.id)?.updatedAt !== agent.updatedAt) reindex(paseo, agent.id, agent.updatedAt);
      }
      if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) break;
      cursor = result.pageInfo.nextCursor;
    }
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
      await append(APPROVALS_FILE, { t: "req", agentId: agent.id, id: request.id, at: new Date().toISOString() } satisfies ApprovalRecord);
    }),
    server.addHook("agent.permission.after", async ({ requestId }) => {
      await ready;
      await append(APPROVALS_FILE, { t: "res", id: requestId, at: new Date().toISOString() } satisfies ApprovalRecord);
    }),
  ];

  server.handle(statsRpc, async ({ days, utcOffsetMinutes }, { paseo }) => {
    await sync(paseo);
    const [turns, approvals] = await Promise.all([
      readJsonLines<TurnRecord>(TURNS_FILE),
      readJsonLines<ApprovalRecord>(APPROVALS_FILE),
    ]);
    return summarize({ days, utcOffsetMinutes, index, meta, turns, approvals, recordingSince, indexing: firstTime.size });
  });

  return () => {
    stopped = true;
    for (const remove of removers) remove();
  };
}

export function summarize(input: {
  days: number;
  utcOffsetMinutes: number;
  index: Map<string, AgentIndex>;
  meta: Map<string, AgentMeta>;
  turns: TurnRecord[];
  approvals: ApprovalRecord[];
  recordingSince: string | null;
  indexing: number;
}): StatsSummary {
  const { days, utcOffsetMinutes, index, meta, turns, approvals } = input;
  const offsetMs = utcOffsetMinutes * 60_000;
  const dayOf = (iso: string) => new Date(Date.parse(iso) + offsetMs).toISOString().slice(0, 10);
  const today = dayOf(new Date().toISOString());
  const dates: string[] = [];
  for (let i = days - 1; i >= 0; i--) dates.push(new Date(Date.parse(today) - i * 86_400_000).toISOString().slice(0, 10));
  const inRange = (iso: string) => {
    const day = dayOf(iso);
    return day >= dates[0]! && day <= today;
  };
  const projectOf = (agentId: string) => meta.get(agentId)?.projectKey ?? "unknown";

  const dayMap = new Map(dates.map((date) => [date, { prompts: 0, projects: new Map<string, number>(), sessions: new Map<string, { prompts: number; tokens: number }>() }]));
  const sessions = new Set<string>();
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

  for (const [agentId, entry] of index) {
    const info = meta.get(agentId);
    // Older agents may have no stored timeline; count the session on its last prompt's day.
    const last = info?.lastUserMessageAt;
    if (!entry.prompts.length && !entry.tools.length && last && inRange(last)) {
      const day = dayMap.get(dayOf(last))!;
      if (!day.sessions.has(agentId)) day.sessions.set(agentId, { prompts: 0, tokens: 0 });
      sessions.add(agentId);
      project(projectOf(agentId)).sessions.add(agentId);
    }
    for (const at of entry.prompts) {
      if (!inRange(at)) continue;
      const day = dayMap.get(dayOf(at))!;
      prompts++;
      day.prompts++;
      const key = projectOf(agentId);
      day.projects.set(key, (day.projects.get(key) ?? 0) + 1);
      const session = day.sessions.get(agentId) ?? { prompts: 0, tokens: 0 };
      session.prompts++;
      day.sessions.set(agentId, session);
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

  const totals = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, costUsd: 0, costTurns: 0, turns: 0 };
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
  for (const turn of turns) {
    if (!inRange(turn.endedAt)) continue;
    totals.turns++;
    const usage = turn.usage ?? {};
    const cached = usage.cachedInputTokens ?? 0;
    const fresh = Math.max(0, (usage.inputTokens ?? 0) - (turn.provider === "codex" ? cached : 0));
    const tokens = fresh + cached + (usage.outputTokens ?? 0);
    totals.inputTokens += fresh;
    totals.cachedInputTokens += cached;
    totals.outputTokens += usage.outputTokens ?? 0;
    const cost = turnCost.get(turn);
    if (cost !== undefined) {
      totals.costUsd += cost;
      totals.costTurns++;
    }
    sessions.add(turn.agentId);
    const row = project(projectOf(turn.agentId));
    row.sessions.add(turn.agentId);
    row.tokens += tokens;
    row.costUsd += cost ?? 0;
    const day = dayMap.get(dayOf(turn.endedAt))!;
    const session = day.sessions.get(turn.agentId) ?? { prompts: 0, tokens: 0 };
    session.tokens += tokens;
    day.sessions.set(turn.agentId, session);
  }

  const requested = new Map<string, string>();
  let approvalCount = 0;
  let approvalWaitMs = 0;
  for (const row of approvals) {
    if (row.t === "req") requested.set(row.id, row.at);
    else {
      const at = requested.get(row.id);
      requested.delete(row.id);
      if (!at || !inRange(at)) continue;
      approvalCount++;
      approvalWaitMs += Math.max(0, Date.parse(row.at) - Date.parse(at));
    }
  }

  const listedAgents = new Set<string>(sessions);
  for (const day of dayMap.values()) for (const agentId of day.sessions.keys()) listedAgents.add(agentId);

  return {
    recordingSince: input.recordingSince,
    indexing: input.indexing,
    totals: { sessions: sessions.size, prompts, approvals: approvalCount, approvalWaitMs: Math.round(approvalWaitMs), ...totals },
    days: dates.map((date) => {
      const day = dayMap.get(date)!;
      return {
        date,
        prompts: day.prompts,
        projects: [...day.projects].map(([key, n]) => ({ key, prompts: n })).sort((a, b) => b.prompts - a.prompts),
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
  };
}
