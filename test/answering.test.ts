import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAnswers, isAnswered, parseQuestions } from "../client/question-form.ts";
import { nextInQueue, waitingQueue } from "../client/waiting-queue.ts";

type Live = Parameters<typeof waitingQueue>[0];

test("the queue holds approvals and unanswered replies, longest wait first", () => {
  const live = new Map(
    Object.entries({
      "h/new": { pending: [{}], attentionSince: "3", awaitingReplySince: null },
      "h/idle": { pending: [], attentionSince: "0", awaitingReplySince: null },
      "h/reply": { pending: [], attentionSince: "1", awaitingReplySince: "1" },
      "k/old": { pending: [{}], attentionSince: "2", awaitingReplySince: null },
    }),
  ) as unknown as Live;
  assert.deepEqual(waitingQueue(live).map((entry) => entry.key), ["h/reply", "k/old", "h/new"]);
});

test("each press moves on, keeps its place when the last one was answered, and wraps", () => {
  const queue = [{ key: "a", since: "1" }, { key: "b", since: "2" }, { key: "c", since: "3" }];
  const next = (cursor: { key: string; since: string } | null) => nextInQueue(queue, cursor)?.key;
  assert.deepEqual([null, queue[0]!, { key: "gone", since: "2" }, queue[2]!].map(next), ["a", "b", "c", "a"]);
  assert.equal(nextInQueue([], queue[0]!), null);
});

test("answers go out under the question and its header, as Paseo's own card sends them", () => {
  const questions = parseQuestions({
    questions: [
      { question: "Which sizes?", header: "Sizes", options: [{ label: "S" }, { label: "M" }], multiSelect: true, allowOther: true },
      { question: "Which color?", header: "Color", options: [{ label: "Red" }], allowOther: true },
    ],
  })!;
  assert.deepEqual(buildAnswers(questions, [{ selected: [0, 1], text: " XL " }, { selected: [], text: "Blue" }]), {
    Sizes: "S, M, XL",
    "Which sizes?": "S, M, XL",
    Color: "Blue",
    "Which color?": "Blue",
  });
  assert.equal(isAnswered(questions[1]!, { selected: [], text: " " }), false);
  assert.equal(parseQuestions({ questions: [{ question: "No header", options: [] }] }), null);
});
