import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useSyncExternalStore } from "react";
import { notesSubscription, type Notes } from "../shared/notes";
import { shared } from "./shared-state";

/** One host's notes. A plugin can only ask its own host, so every host's copy adds a source. */
export interface NoteSource {
  file: Notes | null;
  error: string | null;
}

const RETRY_MS = 10_000;

const { hostNotes } = shared;
const notify = () => {
  hostNotes.version++;
  hostNotes.listeners.forEach((listener) => listener());
};

export function addNoteSource(client: PluginClientContext): () => void {
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let release = () => {};
  const source: NoteSource = { file: null, error: null };
  const open = () => {
    const again = () => {
      if (stopped) return;
      clearTimeout(retry);
      retry = setTimeout(open, RETRY_MS);
    };
    const handle = client.subscribe(
      notesSubscription,
      {},
      ({ file, error }) => {
        // A file that cannot be read keeps the notes shown before.
        if (error === null) source.file = file;
        source.error = error;
        notify();
      },
      { onClosed: again },
    );
    release = () => void handle.release().catch(() => {});
    handle.ready.catch(again);
  };
  hostNotes.sources.add(source);
  open();
  return () => {
    stopped = true;
    clearTimeout(retry);
    hostNotes.sources.delete(source);
    release();
    notify();
  };
}

export interface AllNotes extends Notes {
  /** Some connected host has notes. */
  available: boolean;
  error: string | null;
}

/** Each session's latest note, and the Git and change request states from the file written last. */
function newestEntries(files: readonly Notes[]): Pick<Notes, "notes" | "git" | "mrs"> {
  const notes: Notes["notes"] = {};
  const git: Notes["git"] = {};
  const mrs: Notes["mrs"] = {};
  // Oldest file first, so what only it knows stays and the rest is replaced.
  for (const file of [...files].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))) {
    Object.assign(git, file.git);
    Object.assign(mrs, file.mrs);
    for (const [id, note] of Object.entries(file.notes)) {
      if (notes[id] && notes[id].readAt > note.readAt) continue;
      notes[id] = note;
    }
  }
  return { notes, git, mrs };
}

let read: { version: number; all: AllNotes } | null = null;

/** The notes of every host together. The same object until one changes. */
function readNotes(): AllNotes {
  if (read?.version !== hostNotes.version) {
    const sources = [...hostNotes.sources];
    const files = sources.flatMap(({ file }) => file ?? []);
    read = {
      version: hostNotes.version,
      all: {
        available: files.length > 0,
        error: sources.find(({ error }) => error)?.error ?? null,
        updatedAt: files.map((file) => file.updatedAt).sort().at(-1) ?? "",
        hidden: files.flatMap((file) => file.hidden),
        ...newestEntries(files),
        closer: files.find((file) => file.closer)?.closer ?? null,
      },
    };
  }
  return read.all;
}

function subscribe(listener: () => void) {
  hostNotes.listeners.add(listener);
  return () => void hostNotes.listeners.delete(listener);
}

export const useNotes = (): AllNotes => useSyncExternalStore(subscribe, readNotes, readNotes);
