import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const STATS_RANGES = [1, 7, 30] as const;

const count = z.number().int().nonnegative();

const statsSchema = z.object({
  /** When this host started recording turns and approvals; tokens, cost and waits exist only after it. */
  recordingSince: z.string().nullable(),
  /** Agents whose timelines are still being read for the first time. */
  indexing: count,
  totals: z.object({
    sessions: count,
    prompts: count,
    turns: count,
    inputTokens: count,
    cachedInputTokens: count,
    outputTokens: count,
    costUsd: z.number().nonnegative(),
    /** Turns that reported a cost; the rest show no cost. */
    costTurns: count,
    approvals: count,
    approvalWaitMs: count,
    /** The equally long period before; null where its data does not cover that whole period. */
    previous: z.object({
      sessions: count.nullable(),
      prompts: count.nullable(),
      tokens: count.nullable(),
      costUsd: z.number().nonnegative().nullable(),
      approvalWaitMs: count.nullable(),
      cacheHit: z.number().min(0).max(1).nullable(),
    }),
  }),
  days: z.array(
    z.object({
      date: z.string(),
      prompts: count,
      tokens: count,
      costUsd: z.number().nonnegative(),
      projects: z.array(z.object({ key: z.string(), prompts: count, tokens: count, costUsd: z.number().nonnegative() })),
      sessions: z.array(z.object({ agentId: z.string(), prompts: count, tokens: count })),
    }),
  ),
  agents: z.array(
    z.object({
      agentId: z.string(),
      title: z.string().nullable(),
      provider: z.string(),
      model: z.string().nullable(),
      projectKey: z.string(),
      projectName: z.string(),
    }),
  ),
  skills: z.array(z.object({ name: z.string(), count })),
  mcp: z.array(
    z.object({
      server: z.string(),
      tools: z.array(z.object({ tool: z.string(), count, internal: z.boolean() })),
    }),
  ),
  toolFailures: z.array(z.object({ name: z.string(), calls: count, failed: count })),
  /** Prompts by each session's current model, back as far as saved chats go. */
  models: z.array(z.object({ provider: z.string(), model: z.string().nullable(), prompts: count })),
  /** Recorded turns by the model each turn ran on. */
  modelUsage: z.array(
    z.object({ provider: z.string(), model: z.string().nullable(), turns: count, tokens: count, costUsd: z.number().nonnegative() }),
  ),
  projects: z.array(
    z.object({ key: z.string(), name: z.string(), sessions: count, tokens: count, costUsd: z.number().nonnegative() }),
  ),
  /** Sessions that used the most recorded tokens in the range. */
  heavySessions: z.array(
    z.object({
      agentId: z.string(),
      prompts: count,
      tokens: count,
      costUsd: z.number().nonnegative(),
      inputTokens: count,
      cachedInputTokens: count,
    }),
  ),
  /** Prompts sent after the session's cache had expired, back as far as Claude transcripts go. */
  cacheMisses: z.object({
    count,
    /** Tokens sent again because of it. */
    tokens: count,
    medianIdleMs: count,
    previousTokens: count.nullable(),
    /** Caches gone before they expired. No prompt was late, so they are not in the figures above. */
    lostEarly: z.object({ count, tokens: count }),
    projects: z.array(z.object({ key: z.string(), count, tokens: count })),
  }),
  outcomes: z.object({
    completed: count,
    canceled: count,
    failed: count,
    byModel: z.array(z.object({ provider: z.string(), model: z.string().nullable(), completed: count, canceled: count, failed: count })),
  }),
  /** Answered approvals by tool and request kind. Before 1.3 neither was recorded ("unclassified"). */
  approvalsByTool: z.array(
    z.object({ name: z.string(), kind: z.string(), count, waitMs: count, medianMs: count, allowed: count, denied: count }),
  ),
});

export type StatsSummary = z.infer<typeof statsSchema>;

/** Usage on the plugin's own host for the last `days` local days. */
export const statsRpc = defineRpc({
  name: "stats.summary",
  input: z.object({
    days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
    /** Minutes to add to UTC for the viewer's local day boundaries. */
    utcOffsetMinutes: z.number().int().min(-840).max(840),
  }),
  output: statsSchema,
});

/** Claude Code permission rules for what was always allowed on the plugin's own host, over all recorded approvals. */
export const allowRulesRpc = defineRpc({
  name: "stats.allow-rules",
  input: z.object({}),
  output: z.object({ rules: z.array(z.object({ rule: z.string(), allowed: count, waitMs: count })) }),
});

/** The stats screen's last range and whether Paseo's own bookkeeping tools count, kept on each device. */
export const STATS_PREFERENCES = defineSettings({
  id: "stats-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    days: z.union([z.literal(1), z.literal(7), z.literal(30)]).catch(7),
    showPaseoInternal: z.boolean().catch(false),
  }),
});
