import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { gitSchema, mrSchema, notesFile, noteSchema, notesSubscription, type Notes } from "../shared/notes.ts";

const POLL_MS = 3_000;

export interface NotesEvent {
  file: Notes | null;
  error: string | null;
}

/** The entries that fit; one that does not must not take the others with it. */
function validEntries(entries: unknown, schema: { safeParse(value: unknown): { success: boolean } }): Record<string, unknown> {
  return Object.fromEntries(Object.entries((entries ?? {}) as Record<string, unknown>).filter(([, entry]) => schema.safeParse(entry).success));
}

async function readNotes(path: string): Promise<NotesEvent> {
  try {
    const file = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    return { file: notesFile.parse({ ...file, notes: validEntries(file.notes, noteSchema), git: validEntries(file.git, gitSchema), mrs: validEntries(file.mrs, mrSchema) }), error: null };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { file: null, error: null };
    return { file: null, error: "The notes file could not be read." };
  }
}

/**
 * Calls back with the notes now and after each change, until stopped. Looks at the file's time
 * instead of watching it, because its writer replaces the file, which ends a watch.
 */
export function watchNotes(path: string, onNotes: (event: NotesEvent) => void, pollMs = POLL_MS): () => void {
  let seen: string | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async () => {
    const version = await stat(path).then(({ mtimeMs, ino }) => `${mtimeMs}:${ino}`, () => "none");
    if (version !== seen) {
      const event = await readNotes(path);
      if (stopped) return;
      seen = version;
      onNotes(event);
    }
    if (!stopped) timer = setTimeout(look, pollMs);
  };
  void look();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function registerNotes(server: PluginServerContext) {
  const path = join(process.env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "grid-view", "notes.json");
  // Pushes that fail belong to a device that left.
  server.handle(notesSubscription, async (_input, { push }) => watchNotes(path, (event) => void push(event).catch(() => {})));
}
