import assert from "node:assert/strict";
import { test } from "node:test";
import type { GitState } from "../shared/notes.ts";
import { gitBadges, removal } from "../client/git-state.ts";

type Repo = Extract<GitState, { isGit: true }>;
const repo = (extra: Partial<Repo> = {}): Repo => ({
  isGit: true, cwd: "/w", worktree: true, behind: 0, branch: "b", dirty: false, remote: "r", ahead: 0, unpushed: 0, prKnown: true, pr: null, ...extra,
});
const pr = (extra: Partial<NonNullable<Repo["pr"]>> = {}) => ({ forge: "gitlab", number: 7, url: "u", title: "", state: "open", draft: false, conflict: false, threads: false, ...extra });
const texts = (git: GitState | undefined) => {
  const { commit, push, folder } = gitBadges(git);
  return [commit, push, folder].map((badge) => badge?.text ?? null);
};

test("a merged worktree can go, but only after a check when it has commits no remote has", () => {
  const merged = repo({ pr: pr({ state: "merged" }) });
  assert.deepEqual(texts(merged), ["깨끗", "!7 병합됨", "지울 수 있음"]);
  const squashed = repo({ ahead: 15, unpushed: 15, pr: pr({ state: "merged" }) });
  assert.deepEqual(texts(squashed), ["깨끗", "!7 병합됨", "확인 후 삭제"]);
  assert.equal(gitBadges(merged, false).folder?.text, "worktree 유지");
  assert.equal(gitBadges(merged, true, true).folder?.text, "다른 세션 사용");
});

test("work that exists only here, or a folder in use, is never removable", () => {
  for (const git of [repo({ dirty: true }), repo({ dirty: null }), repo({ ahead: 2, unpushed: 2 }), repo({ ahead: 2 }), repo({ ahead: 1, pr: pr({ state: "closed" }) }), repo({ pr: pr() }), repo({ worktree: false }), undefined]) {
    assert.equal(removal(git, false), "no");
  }
  assert.equal(removal(repo(), true), "no");
  assert.equal(removal(repo(), false), "yes");
});

test("commits missing from an open change request show before its own state", () => {
  assert.equal(texts(repo({ ahead: 3, unpushed: 2, pr: pr() }))[1], "push 전 2개");
  assert.equal(texts(repo({ ahead: 3, unpushed: 2, behind: 4, pr: pr() }))[1], "!7 원격과 다름");
  assert.equal(texts(repo({ ahead: 3, unpushed: 2, behind: 4, pr: pr({ conflict: true }) }))[1], "!7 rebase 필요");
});

test("each state of a branch and its change request has its words", () => {
  assert.equal(texts(repo({ ahead: 2, unpushed: 2 }))[1], "push 전 2개");
  assert.equal(texts(repo({ ahead: 2 }))[1], "push 됨, MR 없음");
  assert.equal(texts(repo({ ahead: 2, prKnown: false }))[1], "MR 확인 못 함");
  assert.equal(texts(repo({ remote: null }))[1], "원격 없음");
  assert.equal(texts(repo({ pr: pr({ draft: true, conflict: true }) }))[1], "!7 rebase 필요");
  assert.equal(texts(repo({ pr: pr({ forge: "github", draft: true }) }))[1], "#7 Draft");
  assert.equal(texts(repo({ pr: pr({ threads: true }) }))[1], "!7 스레드 남음");
});

test("a shared folder, no repository, a missing folder and an unknown one", () => {
  assert.deepEqual(texts(repo({ worktree: false, dirty: true })), ["본 폴더에 변경", null, "본 폴더"]);
  assert.deepEqual(texts({ isGit: false, missing: false }), ["git 아님", null, null]);
  assert.deepEqual(texts({ isGit: false, missing: true }), [null, null, "이미 정리됨"]);
  assert.deepEqual(texts(undefined), ["확인 못 함", null, null]);
});
