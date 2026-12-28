import type { PluginServerContext } from "@getpaseo/plugin/server";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { importPinsRpc, pinsSubscription, setPinRpc } from "../shared/pins.ts";

export interface StoredPin {
  id: string;
  at: number;
}

/** The pins of this host's sessions, for every device that connects to it. */
export function createPinStore(file: string) {
  let pins: Map<string, number> | null = null;
  const watchers = new Set<(pins: StoredPin[]) => void>();
  /** One change at a time: each writes the whole file. */
  let queue: Promise<unknown> = Promise.resolve();

  /** Throws for a file that cannot be read, so that it is not replaced by an empty one. */
  async function load(): Promise<Map<string, number>> {
    if (pins) return pins;
    const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "{}";
      throw error;
    });
    return (pins = new Map(Object.entries(JSON.parse(text) as Record<string, number>)));
  }

  const list = (from: ReadonlyMap<string, number>): StoredPin[] => [...from].map(([id, at]) => ({ id, at }));

  function change(edit: (pins: Map<string, number>) => void): Promise<void> {
    const run = queue.then(async () => {
      const next = new Map(await load());
      edit(next);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(Object.fromEntries(next)));
      await rename(`${file}.tmp`, file);
      pins = next;
      for (const watcher of watchers) watcher(list(next));
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    read: async () => list(await load()),
    set: (id: string, pinned: boolean, now: number) =>
      change((next) => {
        if (!pinned) next.delete(id);
        else if (!next.has(id)) next.set(id, now);
      }),
    add: (added: readonly StoredPin[]) =>
      change((next) => {
        for (const { id, at } of added) if (!next.has(id)) next.set(id, at);
      }),
    /** Calls back after each change, until stopped. */
    watch(watcher: (pins: StoredPin[]) => void): () => void {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
  };
}

export function registerPins(server: PluginServerContext) {
  const store = createPinStore(join(process.env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "grid-view", "pins.json"));
  server.handle(setPinRpc, async ({ id, pinned }) => {
    await store.set(id, pinned, Date.now());
    return {};
  });
  server.handle(importPinsRpc, async ({ pins }) => {
    await store.add(pins);
    return {};
  });
  server.handle(pinsSubscription, async (_input, { push }) => {
    // Pushes that fail belong to a device that left.
    const stop = store.watch((pins) => void push({ pins }).catch(() => {}));
    try {
      await push({ pins: await store.read() });
    } catch (error) {
      stop();
      throw error;
    }
    return stop;
  });
}
