import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { readPanorama } from "../server/panorama-docs.ts";

/** A project folder with these files. */
async function folder(t: TestContext, files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "panorama-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  return dir;
}

test("a project without documents has an empty Panorama", async (t) => {
  assert.deepEqual(await readPanorama(await folder(t, { "README.md": "# App" })), { intent: null, roadmap: null, decisions: [], large: [] });
});

test("the intent's parts come from its headings, whatever they are called exactly", async (t) => {
  const dir = await folder(t, {
    "docs/intent.md": [
      "# 비서: Intent", "", "작성: 2026-11-08 · 상태: 초안, 검토 대기", "",
      "## 한 줄", "", "일을 맡기는 **비서**.", "",
      "## 왜 지금", "", "- 세션을 직접 찾아다닌다.", "", "### 더", "", "자세히", "",
      "## 목표 (1차)", "", "1. 한 곳에 맡긴다.", "",
      "## 성공의 모습", "", "맡기고 잊는다.", "",
      "## 1차에서 하지 않는 것 (non-goals)", "", "- 대시보드", "",
      "## 실패로 보는 것 (anti-goals)", "", "- 알림 피로",
    ].join("\n"),
  });
  assert.deepEqual((await readPanorama(dir)).intent, {
    draft: true, checkedOn: null,
    line: "일을 맡기는 **비서**.",
    why: "- 세션을 직접 찾아다닌다.\n\n### 더\n\n자세히",
    goals: "1. 한 곳에 맡긴다.",
    success: "맡기고 잊는다.",
    nonGoals: "- 대시보드",
  });
});

test("only the lines before the first part say whether a document is a draft", async (t) => {
  const draft = async (head: string, body = "") => (await readPanorama(await folder(t, { "docs/intent.md": `# A\n\n${head}\n\n## 목표\n\n${body}` }))).intent;
  assert.equal((await draft("상태: **초안** (2027-01-02) · 근거: 말"))?.draft, true);
  assert.equal((await draft("> Status: draft"))?.draft, true);
  assert.equal((await draft("확인: 2027-01-02", "상태: 초안인 문서에는 Draft를 붙인다."))?.draft, false);
  assert.equal((await draft("확인: 2027-01-02"))?.checkedOn, "2027-01-02");
  // A heading with nothing under it is a question still open, not a text.
  assert.equal((await draft("", "  \n"))?.goals, null);
  // No one-line goal is made up from the others.
  assert.equal((await draft("", "1. 하나"))?.line, null);
});

const ROADMAP = `# Roadmap

원본: [일정표](https://jira.x/board/1), https://wiki.x/plan 과 planning/roadmap.html
확인: 2027-01-02

## 1. 화면 캡처 — 끝남
끝나는 조건: 화면 30개가 저장된다.
플랜: docs/me/capture/capture-plan.md

## 2. 핵심 e2e 흐름 — 진행 중
끝나는 조건: 핵심 흐름 20개가
CI에서 통과한다.
플랜:
- [e2e](docs/me/e2e/e2e-plan.md)
- \`docs/me/gone/gone-plan.md\`

## 3. overlay-kit 전환 - 예정
끝나는 조건:

## 4. 그다음 단계
`;

test("the roadmap's stages carry their state, end and the progress of their plans", async (t) => {
  const dir = await folder(t, {
    "docs/roadmap.md": ROADMAP,
    "docs/me/capture/capture-plan.md": "- [x] 하나\n- [X] 둘\n",
    "docs/me/e2e/e2e-plan.md": "## 단계\n- [x] 하나\n  - [ ] 그 안의 일\n1. [ ] 셋\n\n```md\n- [ ] 보기\n```\n본문의 [x] 는 세지 않는다.\n",
  });
  const plan = (path: string, done: number, total: number, problem: string | null = null) => ({ path, done, total, problem });
  assert.deepEqual((await readPanorama(dir)).roadmap, {
    draft: false,
    checkedOn: "2027-01-02",
    sources: [
      { label: "일정표", url: "https://jira.x/board/1" },
      { label: "wiki.x/plan", url: "https://wiki.x/plan" },
      { label: "planning/roadmap.html", url: null },
    ],
    stages: [
      { name: "1. 화면 캡처", state: "done", until: "화면 30개가 저장된다.", plans: [plan("docs/me/capture/capture-plan.md", 2, 2)] },
      { name: "2. 핵심 e2e 흐름", state: "now", until: "핵심 흐름 20개가 CI에서 통과한다.", plans: [plan("docs/me/e2e/e2e-plan.md", 1, 3), plan("docs/me/gone/gone-plan.md", 0, 0, "missing")] },
      { name: "3. overlay-kit 전환", state: "next", until: null, plans: [] },
      { name: "4. 그다음 단계", state: null, until: null, plans: [] },
    ],
  });
});

test("a plan outside the project is not read, also through a link", async (t) => {
  const other = await folder(t, { "secret.md": "- [x] a\n" });
  const dir = await folder(t, { "docs/roadmap.md": `## A — 진행 중\n플랜: ../secret.md, ${other}/secret.md, docs/link.md, .env, docs\n` });
  await symlink(join(other, "secret.md"), join(dir, "docs/link.md"));
  const { roadmap } = await readPanorama(dir);
  assert.deepEqual(roadmap?.stages[0]?.plans.map(({ path, total, problem }) => [path, total, problem]), [
    ["../secret.md", 0, "refused"], [`${other}/secret.md`, 0, "refused"], ["docs/link.md", 0, "refused"], [".env", 0, "refused"], ["docs", 0, "refused"],
  ]);
});

test("a document over 200 KB is named instead of read", async (t) => {
  const big = "- [x] a\n".repeat(30_000);
  const dir = await folder(t, { "docs/intent.md": big, "docs/roadmap.md": "## A — 진행 중\n플랜: docs/a-plan.md\n", "docs/a-plan.md": big });
  const { intent, roadmap, large } = await readPanorama(dir);
  assert.equal(intent, null);
  assert.deepEqual(roadmap?.stages[0]?.plans, [{ path: "docs/a-plan.md", done: 0, total: 0, problem: "large" }]);
  assert.deepEqual(large, ["docs/intent.md"]);
});

test("the five newest decisions come from the log and the ADR folders, with their reasons", async (t) => {
  const dir = await folder(t, {
    "docs/decisions.md": [
      "# Decision Log", "", "새 결정은 아래에 더한다.", "",
      "## 읽는 법", "", "번호순이다.", "",
      "## D2 (2026-06-11) — 역할 분리", "", "작성자와 리뷰어를 나눈다.", "",
      "## D4 (2026-07-28) — 쓰기는 한 곳에서", "", "동시에 쓰지 않는다. 근거: 서로 덮어쓴 일이", "세 번 있었다.", "", "다른 문단.", "",
      "## 2026-12-18 이름 정하기", "", "**이유:** 겹치지 않는다.",
      "## D5 (2026-08-20) — A", "## D6 (2026-08-26) — B", "", "### 배경", "", "뒤의 문단",
    ].join("\n"),
    "docs/adr/0001-storage.md": "---\nstatus: accepted\ndate: 2026-12-20\n---\n\n# SQLite로 저장한다\n\n날짜로 바로 찾는다.\n",
    "docs/adr/README.md": "# ADR 목록",
  });
  assert.deepEqual((await readPanorama(dir)).decisions, [
    { title: "SQLite로 저장한다", date: "2026-12-20", reason: "날짜로 바로 찾는다." },
    { title: "이름 정하기", date: "2026-12-18", reason: "겹치지 않는다." },
    { title: "D6 — B", date: "2026-08-26", reason: "뒤의 문단" },
    { title: "D5 — A", date: "2026-08-20", reason: null },
    { title: "D4 — 쓰기는 한 곳에서", date: "2026-07-28", reason: "서로 덮어쓴 일이 세 번 있었다." },
  ]);
});

test("decisions without a date go by their place, the last one first", async (t) => {
  const log = await folder(t, { "docs/decisions.md": "## 하나\n\n가\n\n## 둘\n\n나\n" });
  assert.deepEqual((await readPanorama(log)).decisions.map(({ title }) => title), ["둘", "하나"]);
  const adr = await folder(t, { "adr/0002-b.md": "# 둘\n", "adr/0010-c.md": "# 열\n", "adr/0001-a.md": "# 하나\n" });
  assert.deepEqual((await readPanorama(adr)).decisions.map(({ title }) => title), ["열", "둘", "하나"]);
});

const roadmapOf = async (t: TestContext, text: string, files: Record<string, string> = {}) => (await readPanorama(await folder(t, { "docs/roadmap.md": text, ...files }))).roadmap!;

test("a code block ends only where Markdown ends it", async (t) => {
  const plan = "- [x] 진짜\n\n````md\n```\n- [ ] 안의 안\n```\n- [ ] 보기\n````\n\n```\n~~~\n- [ ] 보기\n```\n";
  const { stages } = await roadmapOf(t, "## A — 진행 중\n플랜: docs/p.md\n", { "docs/p.md": plan });
  assert.deepEqual([stages[0]!.plans[0]!.done, stages[0]!.plans[0]!.total], [1, 1]);
  const { intent } = await readPanorama(await folder(t, { "docs/intent.md": "# A\n\n```npm test```\n\n## 목표\n\n하나\n" }));
  assert.equal(intent?.goals, "하나");
});

test("the roadmap's fields can share a line or be list items", async (t) => {
  const shared = await roadmapOf(t, "확인: 2027-01-02 · 원본: https://jira.x/1 · 작성: 2026-12-01\n");
  assert.deepEqual([shared.checkedOn, shared.sources], ["2027-01-02", [{ label: "jira.x/1", url: "https://jira.x/1" }]]);
  const { stages } = await roadmapOf(t, "## A — 진행 중\n- **끝나는 조건:** 다 된다.\n- 플랜:\n  - docs/p.md\n  - ./docs/p.md\n", { "docs/p.md": "- [x] a\n- [ ] b\n" });
  // A plan named twice counts once.
  assert.deepEqual([stages[0]!.until, stages[0]!.plans], ["다 된다.", [{ path: "docs/p.md", done: 1, total: 2, problem: null }]]);
});

test("a stage is finished only when its heading says so", async (t) => {
  const { stages } = await roadmapOf(t, "## A — 완료 예정\n## B — 끝남 (12-28)\n## C — 진행 중 (1월 완료 예정)\n## D — 완료율 높이기\n## 5. E\n## 새 단계\n## 참고\n\n메모\n");
  // A note is not a stage, but a heading with nothing under it yet is one.
  assert.deepEqual(stages.map(({ name, state }) => [name, state]), [["A", "next"], ["B", "done"], ["C", "now"], ["D — 완료율 높이기", null], ["5. E", null], ["새 단계", null]]);
});

test("an ADR's reason is its context, not its date or status", async (t) => {
  const reason = async (body: string) => (await readPanorama(await folder(t, { "docs/adr/0001-a.md": `# 1. Use Postgres\n\n${body}` }))).decisions[0];
  assert.deepEqual(await reason("Date: 2026-12-20\n\n## Status\n\nAccepted\n\n## Context\n\nWe need joins.\n"), { title: "1. Use Postgres", date: "2026-12-20", reason: "We need joins." });
  assert.deepEqual(await reason("- Status: accepted\n- Date: 2026-12-21\n\n## 결정\n\n하나로 쓴다.\n"), { title: "1. Use Postgres", date: "2026-12-21", reason: "하나로 쓴다." });
});
