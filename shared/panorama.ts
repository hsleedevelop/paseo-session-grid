import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** A text of the document as it stands there, or null when it says nothing. */
const part = z.string().nullable();

/** `docs/intent.md`: why the project exists. */
export const intentSchema = z.object({
  draft: z.boolean(),
  /** When a person last confirmed it, as yyyy-mm-dd. */
  checkedOn: z.string().nullable(),
  /** The goal in one line. */
  line: part,
  why: part,
  goals: part,
  success: part,
  nonGoals: part,
});

/** A plan a stage names. Without `problem`, its checkboxes. */
export const planSchema = z.object({
  path: z.string(),
  done: z.number(),
  total: z.number(),
  problem: z.enum(["missing", "large", "refused"]).nullable(),
});

export const stageSchema = z.object({
  name: z.string(),
  /** Null when the heading gives no state the plugin knows. */
  state: z.enum(["done", "now", "next"]).nullable(),
  /** What ends the stage. */
  until: part,
  plans: z.array(planSchema),
});

/** `docs/roadmap.md`: the stages in order. */
export const roadmapSchema = z.object({
  draft: z.boolean(),
  checkedOn: z.string().nullable(),
  /** Where the plan really lives: web addresses, or paths and names as written. */
  sources: z.array(z.object({ label: z.string(), url: z.string().nullable() })),
  stages: z.array(stageSchema),
});

export const decisionSchema = z.object({ title: z.string(), date: z.string().nullable(), reason: part });

export const panoramaDocsSchema = z.object({
  intent: intentSchema.nullable(),
  roadmap: roadmapSchema.nullable(),
  /** The newest few, newest first. */
  decisions: z.array(decisionSchema),
  /** Documents too large to read, by path. */
  large: z.array(z.string()),
});

/** One of the host's projects, with what its documents say. */
export const panoramaProjectSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  /** Its folder on the host. */
  root: z.string(),
  /** The remote, when the project is a whole repository. */
  remote: z.string().nullable(),
  /** The time of its last commit. */
  committedAt: z.string().nullable(),
  docs: panoramaDocsSchema,
});

export type Intent = z.infer<typeof intentSchema>;
export type Plan = z.infer<typeof planSchema>;
export type Stage = z.infer<typeof stageSchema>;
export type Roadmap = z.infer<typeof roadmapSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type PanoramaDocs = z.infer<typeof panoramaDocsSchema>;
export type PanoramaProject = z.infer<typeof panoramaProjectSchema>;

/** The host's projects. `projects` is null when they are still as in the `version` the caller has. */
export const panoramaListRpc = defineRpc({
  name: "panorama.list",
  input: z.object({ version: z.string().nullable() }),
  output: z.object({ version: z.string(), projects: z.array(panoramaProjectSchema).nullable() }),
});

/** Opens a session in the project's own folder that drafts the missing documents, or finds the one already open. */
export const panoramaCreateRpc = defineRpc({
  name: "panorama.create",
  input: z.object({ projectId: z.string() }),
  output: z.object({ agentId: z.string() }),
});

/** Marks the sessions that draft a Panorama. */
export const PANORAMA_LABEL = "grid-view.panorama";
