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
  }),
  days: z.array(
    z.object({
      date: z.string(),
      prompts: count,
      projects: z.array(z.object({ key: z.string(), prompts: count })),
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
  models: z.array(z.object({ provider: z.string(), model: z.string().nullable(), prompts: count })),
  projects: z.array(
    z.object({ key: z.string(), name: z.string(), sessions: count, tokens: count, costUsd: z.number().nonnegative() }),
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
