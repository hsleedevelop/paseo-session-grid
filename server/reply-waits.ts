import type { PluginServerContext } from "@getpaseo/plugin/server";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { replyWaitsSubscription } from "../shared/reply-waits.ts";

/*
 * Jev, TypeSafe's classifier, says whether a reply in plain sentences needs an answer. The limit was
 * chosen on 100 past replies with exactly this model, question and text length, so a change to any
 * of them needs a new trial (docs/SPEC.md, 19).
 */
const JEV_URL = "https://api.typesafe.ai/v1/systemone";
const JEV_MODEL = "jev-1.14.0";
const QUESTION =
  "This is the end of an AI coding assistant's finished reply. Does the assistant now need the person to answer, approve, choose or do something before it can go on with the work? Answer no when the work is finished or still running by itself, or when it only offers optional extra help or lists things the person may look at later. The reply may be in Korean or English.";
const REPLY_CHARS = 1_500;
const WAITS_FROM = 0.88;
const TIMEOUT_MS = 3_000;

interface JevOptions {
  key: string | undefined;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Whether the reply needs an answer. False when Jev cannot be asked, which leaves the other waiting rules. */
export async function needsAnswer(reply: string, { key, fetch: send = fetch, timeoutMs = TIMEOUT_MS }: JevOptions): Promise<boolean> {
  // By code points, as in the trial, so that an emoji at the cut stays whole.
  const end = Array.from(reply.trim()).slice(-REPLY_CHARS).join("");
  if (!key || !end) return false;
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), timeoutMs);
  try {
    const response = await send(JEV_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: JEV_MODEL, state: { reply_end: end }, questions: { waits: { type: "noul", instructions: QUESTION } } }),
      signal: late.signal,
    });
    if (!response.ok) {
      console.error(`[grid-view] Jev answered with HTTP ${response.status}`);
      return false;
    }
    const answer = (await response.json()) as { answers?: { waits?: { noul?: unknown } } } | null;
    const score = answer?.answers?.waits?.noul;
    if (typeof score !== "number") console.error("[grid-view] Jev's answer has no score");
    return typeof score === "number" && score >= WAITS_FROM;
  } catch (error) {
    // Only the name: the message of a rejected header contains the key.
    console.error(`[grid-view] Jev could not be asked: ${error instanceof Error ? error.name : "unknown error"}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

interface TurnEntry {
  timestamp: string;
  turnId?: string;
  item: { type: string; text?: string };
}

export interface Reply {
  text: string;
  at: string;
}

/** The turn's last message. Null once a newer turn has started. */
export function lastReply(entries: readonly TurnEntry[], turnId: string | null): Reply | null {
  if (turnId === null) return null;
  const entry = entries.findLast(({ item, turnId: id }) => id === turnId && item.type === "assistant_message" && item.text?.trim());
  return entry ? { text: entry.item.text!, at: entry.timestamp } : null;
}

const SESSION_ITEM = /^[-*] .*\]\(paseo:\/\/\S+\/agent\/\S+\)/;

/** Whether a prompt is an alert about other sessions: one line, then a list in which each item links one. */
function isSessionAlert(prompt: string): boolean {
  const [, ...items] = prompt.split("\n").map((line) => line.trim()).filter(Boolean);
  return items.length > 0 && items.every((line) => SESSION_ITEM.test(line));
}

/**
 * Whether the turn only answers such an alert. Those sessions wait themselves, so the questions the
 * reply passes on are not this one's. Any other message in the same turn makes them the user's.
 */
export function answersAlert(entries: readonly TurnEntry[], turnId: string | null): boolean {
  const prompts = turnId === null ? [] : entries.filter(({ item, turnId: id }) => id === turnId && item.type === "user_message");
  return prompts.length > 0 && prompts.every(({ item }) => isSessionAlert(item.text ?? ""));
}

/** The sessions of this host whose last reply needs an answer. Keeps when each was written, never the text. */
export function createReplyWaits(file: string, judge: (reply: string) => Promise<boolean>) {
  const watchers = new Set<(waits: { id: string; at: string }[]) => void>();
  /** Changes with each turn, so that a judgement that arrives late is dropped. */
  const turns = new Map<string, symbol>();
  let saving: Promise<unknown> = Promise.resolve();
  // The marks can be lost: an unreadable file only means that sessions wait by the other rules.
  const loaded = readFile(file, "utf8").then(
    (text) => new Map(Object.entries(JSON.parse(text) as Record<string, string>)),
  ).catch(() => new Map<string, string>());

  const list = (waits: ReadonlyMap<string, string>) => [...waits].map(([id, at]) => ({ id, at }));

  async function save(waits: ReadonlyMap<string, string>): Promise<void> {
    for (const watcher of watchers) watcher(list(waits));
    const write = saving.then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(Object.fromEntries(waits)));
      await rename(`${file}.tmp`, file);
    });
    saving = write.catch(() => {});
    await write;
  }

  /** A turn started, or the session was archived: nothing waits any more. */
  async function clear(id: string): Promise<void> {
    turns.set(id, Symbol());
    const waits = await loaded;
    if (waits.delete(id)) await save(waits);
  }

  return {
    clear,
    async turnEnded(id: string, read: () => Promise<Reply | null>): Promise<void> {
      await clear(id);
      const turn = turns.get(id);
      const reply = await read();
      if (!reply || turns.get(id) !== turn || !(await judge(reply.text)) || turns.get(id) !== turn) return;
      const waits = await loaded;
      waits.set(id, reply.at);
      await save(waits);
    },
    read: async () => list(await loaded),
    /** Calls back after each change, until stopped. */
    watch(watcher: (waits: { id: string; at: string }[]) => void): () => void {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
  };
}

export function registerReplyWaits(server: PluginServerContext) {
  if (!process.env.TYPESAFE_API_KEY) console.log("[grid-view] TYPESAFE_API_KEY is not set, so questions in plain sentences are not marked as waiting");
  const store = createReplyWaits(
    join(process.env.PASEO_HOME || join(homedir(), ".paseo"), "plugin-data", "grid-view", "reply-waits.json"),
    (reply) => needsAnswer(reply, { key: process.env.TYPESAFE_API_KEY }),
  );
  server.addHook("agent.turn.before", async ({ agent }) => store.clear(agent.id));
  server.addHook("agent.archive.after", async ({ agent }) => store.clear(agent.id));
  server.addHook("agent.turn.after", async ({ agent, turnId, outcome }, { paseo }) => {
    // The grid has no card for a background session, so its reply is not sent anywhere.
    if (outcome.kind !== "completed" || agent.background) return;
    await store.turnEnded(agent.id, async () => {
      const page = await paseo.agents.ref(agent.id).timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true, projection: "projected" });
      return page.error || answersAlert(page.entries, turnId) ? null : lastReply(page.entries, turnId);
    });
  });
  server.handle(replyWaitsSubscription, async (_input, { push }) => {
    // Pushes that fail belong to a device that left.
    const stop = store.watch((waits) => void push({ waits }).catch(() => {}));
    try {
      await push({ waits: await store.read() });
    } catch (error) {
      stop();
      throw error;
    }
    return stop;
  });
}
