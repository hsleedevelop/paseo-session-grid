import { defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** What a session is about and what it needs, written by a tool outside the plugin that read it. */
export const noteSchema = z.object({
  name: z.string(),
  section: z.enum(["todo", "waiting", "close"]),
  state: z.string(),
  /** The to-do in a few words, to read at a glance. Empty in older files. */
  action: z.string().catch(""),
  todo: z.string().catch(""),
  /** Someone else is blocked, or users, security or data are at risk. */
  important: z.boolean().catch(false),
  /** An answer to suggest, or empty. */
  reply: z.string().catch(""),
  /** The session's last prompt when it was read: a later one makes the note old. */
  at: z.string(),
  readAt: z.string(),
});

/** The Git state of a session's folder and the change request of its branch. */
export const gitSchema = z.union([
  z.object({ isGit: z.literal(false), missing: z.boolean() }),
  z.object({
    isGit: z.literal(true),
    /** Tells which sessions share the folder. */
    cwd: z.string(),
    /** False for the repository's own folder, which several sessions can share. */
    worktree: z.boolean(),
    branch: z.string().nullable(),
    dirty: z.boolean().nullable(),
    remote: z.string().nullable(),
    /** Commits the base branch does not have, and those no remote has. */
    ahead: z.number(),
    unpushed: z.number(),
    /** Commits the branch's own remote has and the folder does not. */
    behind: z.number(),
    prKnown: z.boolean(),
    pr: z
      .object({
        forge: z.string(),
        number: z.number(),
        url: z.string(),
        state: z.string(),
        draft: z.boolean(),
        conflict: z.boolean(),
        threads: z.boolean(),
      })
      .nullable(),
  }),
]);

/** `notes.json` in the plugin's data folder. Sessions of any host, by agent id. */
export const notesFile = z.object({
  updatedAt: z.string(),
  /** Sessions to leave out unless they wait for an answer or failed. */
  hidden: z.array(z.string()).catch([]),
  notes: z.record(z.string(), noteSchema),
  git: z.record(z.string(), gitSchema),
  /** The session that tidies up and archives others when asked. */
  closer: z.object({ hostId: z.string(), agentId: z.string() }).nullable().catch(null),
});

export type Note = z.infer<typeof noteSchema>;
export type GitState = z.infer<typeof gitSchema>;
export type Notes = z.infer<typeof notesFile>;

/** The host's notes, sent again whenever the file changes. Null without a file. */
export const notesSubscription = defineSubscription({
  name: "notes.watch",
  input: z.object({}),
  event: z.object({ file: notesFile.nullable(), error: z.string().nullable() }),
});
