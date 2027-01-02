import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { shared } from "../client/shared-state.ts";
import { replyWaitSince } from "../client/reply-wait-source.ts";
import { answersAlert, createReplyWaits, lastReply, needsAnswer } from "../server/reply-waits.ts";

const KEY = "test-key";
const answers = (noul: unknown, status = 200) => (async () => Response.json({ answers: { waits: { noul } } }, { status })) as typeof fetch;

/** The lines logged while the test runs. */
function logged(t: TestContext): string[] {
  const lines: string[] = [];
  t.mock.method(console, "error", (line: string) => void lines.push(line));
  return lines;
}

test("a reply needs an answer from a score of 0.88", async () => {
  assert.equal(await needsAnswer("Which one?", { key: KEY, fetch: answers(0.88) }), true);
  assert.equal(await needsAnswer("Done.", { key: KEY, fetch: answers(0.879) }), false);
});

test("only the last 1,500 characters are sent, to the model and with the question of the trial", async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  const send = (async (url: string, init: RequestInit) => {
    sent = { url, init };
    return Response.json({ answers: { waits: { noul: 1 } } });
  }) as unknown as typeof fetch;
  await needsAnswer(`SECRET${"가".repeat(1_499)}🙂\n\n`, { key: KEY, fetch: send });
  assert.equal(sent!.url, "https://api.typesafe.ai/v1/systemone");
  assert.equal((sent!.init.headers as Record<string, string>).Authorization, "Bearer test-key");
  assert.deepEqual(JSON.parse(sent!.init.body as string), {
    model: "jev-1.14.0",
    state: { reply_end: `${"가".repeat(1_499)}🙂` },
    questions: {
      waits: {
        type: "noul",
        instructions:
          "This is the end of an AI coding assistant's finished reply. Does the assistant now need the person to answer, approve, choose or do something before it can go on with the work? Answer no when the work is finished or still running by itself, or when it only offers optional extra help or lists things the person may look at later. The reply may be in Korean or English.",
      },
    },
  });
});

test("without a key or a text nothing is sent", async () => {
  const send = (() => assert.fail("sent")) as unknown as typeof fetch;
  assert.equal(await needsAnswer("Which one?", { key: undefined, fetch: send }), false);
  assert.equal(await needsAnswer("  \n", { key: KEY, fetch: send }), false);
});

test("a failed, late or broken answer does not wait, and the log has neither key nor reply", async (t) => {
  const lines = logged(t);
  const hangs = ((_url: string, { signal }: RequestInit) =>
    new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as unknown as typeof fetch;
  const throws = (async () => {
    throw new TypeError(`"Bearer ${KEY}" is an invalid header value`);
  }) as unknown as typeof fetch;
  const text = (async () => new Response("<html>")) as unknown as typeof fetch;
  for (const send of [hangs, throws, text, answers(1, 500), answers(undefined), answers("1")]) {
    assert.equal(await needsAnswer("Which one?", { key: KEY, fetch: send, timeoutMs: 10 }), false);
  }
  assert.equal(lines.length, 6);
  assert.doesNotMatch(lines.join("\n"), /test-key|Which one/);
});

test("the reply is the last message of the turn that ended", () => {
  const entry = (turnId: string, type: string, text: string, timestamp: string) => ({ turnId, timestamp, item: { type, text } });
  const entries = [
    entry("1", "assistant_message", "Earlier turn?", "1"),
    entry("2", "assistant_message", "I will look.", "2"),
    entry("2", "assistant_message", "Which one?", "3"),
    entry("2", "reasoning", "Hm.", "4"),
  ];
  assert.deepEqual(lastReply(entries, "2"), { text: "Which one?", at: "3" });
  assert.equal(lastReply(entries, "3"), null);
  assert.equal(lastReply(entries, null), null);
});

test("only a list of links to other sessions is an alert answered for them", () => {
  const link = (id: string) => `- waits: [Other [1]](paseo://h/srv_1/agent/${id}), for 31 minutes`;
  const entry = (turnId: string, text: string) => ({ turnId, timestamp: "1", item: { type: "user_message", text } });
  const alert = (...prompts: string[]) => answersAlert([entry("1", "Hi"), ...prompts.map((text) => entry("2", text))], "2");
  assert.equal(alert(`From a script.\n${link("a")}`), true);
  assert.equal(alert(`From a script.\n\n${link("a")}\n${link("b")}\n`), true);
  // About no session, only partly, a link in a sentence, more to do, and joined by the user.
  assert.equal(alert("From a script.\n- sessions could not be read"), false);
  assert.equal(alert(`From a script.\n${link("a")}\n- sessions could not be read`), false);
  assert.equal(alert("Look at [Other](paseo://h/srv_1/agent/a)\nand fix it"), false);
  assert.equal(alert(`Look at these\n${link("a")}\nand fix them`), false);
  assert.equal(alert(`From a script.\n${link("a")}`, "And fix it"), false);
  assert.equal(alert(), false);
  assert.equal(answersAlert([entry("2", `From a script.\n${link("a")}`)], null), false);
});

async function waitsFile(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "reply-waits-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, "data", "reply-waits.json");
}

const reply = (text: string, at: string) => async () => ({ text, at });

test("a judged session waits until its next turn, on every device and after a restart", async (t) => {
  const file = await waitsFile(t);
  const judge = async (text: string) => text.endsWith("?");
  const store = createReplyWaits(file, judge);
  const seen: string[][] = [];
  store.watch((waits) => void seen.push(waits.map(({ id }) => id)));
  await store.turnEnded("asks", reply("Which one?", "1"));
  await store.turnEnded("done", reply("Done.", "2"));
  assert.deepEqual(await createReplyWaits(file, judge).read(), [{ id: "asks", at: "1" }]);
  assert.doesNotMatch(await readFile(file, "utf8"), /Which one/);
  await store.clear("asks");
  assert.deepEqual(seen, [["asks"], []]);
  assert.deepEqual(await createReplyWaits(file, judge).read(), []);
});

test("a judgement that arrives after the next turn started is dropped", async (t) => {
  let answer = (_waits: boolean) => {};
  let judging = () => {};
  const asked = new Promise<void>((resolve) => (judging = resolve));
  const store = createReplyWaits(await waitsFile(t), () => {
    judging();
    return new Promise((resolve) => (answer = resolve));
  });
  const ended = store.turnEnded("a", reply("Which one?", "1"));
  await asked;
  await store.clear("a");
  answer(true);
  await ended;
  assert.deepEqual(await store.read(), []);
});

test("a broken file loses the marks and nothing else", async (t) => {
  const file = await waitsFile(t);
  await createReplyWaits(file, async () => true).turnEnded("a", reply("Which one?", "1"));
  await writeFile(file, "{broken");
  const store = createReplyWaits(file, async () => true);
  assert.deepEqual(await store.read(), []);
  await store.turnEnded("b", reply("Which one?", "2"));
  assert.deepEqual(await createReplyWaits(file, async () => true).read(), [{ id: "b", at: "2" }]);
});

test("a message sent after the reply ends the wait, even before the host says so", (t) => {
  const source = { hostId: () => "h", waits: new Map([["a", "2026-12-30T10:00:00.000Z"]]) };
  shared.replyWaits.add(source);
  t.after(() => shared.replyWaits.delete(source));
  const since = (hostId: string, id: string, lastUserMessageAt: string | null) => replyWaitSince(hostId, { id, lastUserMessageAt });
  assert.equal(since("h", "a", "2026-12-30T09:59:00.000Z"), "2026-12-30T10:00:00.000Z");
  assert.equal(since("h", "a", null), "2026-12-30T10:00:00.000Z");
  assert.equal(since("h", "a", "2026-12-30T10:00:01.000Z"), null);
  assert.equal(since("h", "b", null), null);
  // A host without this version of the plugin has no source.
  assert.equal(since("k", "a", null), null);
});
