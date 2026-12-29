/** What a session's folder still holds, in a few words: is everything committed, pushed, merged and tidied up. */
import type { GitState } from "../shared/notes";

export type Tone = "good" | "warn" | "bad" | "neutral";
export interface GitBadge {
  text: string;
  tone: Tone;
  url?: string;
}
export interface GitBadges {
  commit: GitBadge | null;
  push: GitBadge | null;
  folder: GitBadge | null;
}

type Repo = Extract<GitState, { isGit: true }>;

function changeRequest({ forge, number, url, state, draft, conflict, threads }: NonNullable<Repo["pr"]>): GitBadge {
  const name = `${forge === "gitlab" ? "!" : "#"}${number}`;
  if (state === "merged") return { text: `${name} 병합됨`, tone: "good", url };
  if (state !== "open") return { text: `${name} 병합 없이 닫힘`, tone: "warn", url };
  if (conflict) return { text: `${name} rebase 필요`, tone: "bad", url };
  if (draft) return { text: `${name} Draft`, tone: "warn", url };
  if (threads) return { text: `${name} 스레드 남음`, tone: "warn", url };
  return { text: `${name} 병합 가능`, tone: "warn", url };
}

function pushState(git: Repo): GitBadge | null {
  if (git.pr) {
    const request = changeRequest(git.pr);
    // Once merged, commits that no remote has are usually the ones it squashed.
    if (git.pr.state === "merged" || git.unpushed === 0) return request;
    // Both sides moved: someone else rebased or pushed.
    if (git.behind > 0) return request.tone === "bad" ? request : { ...request, text: `${request.text.split(" ")[0]} 원격과 다름`, tone: "warn" };
    return { ...request, text: `push 전 ${git.unpushed}개`, tone: "bad" };
  }
  if (!git.remote) return { text: "원격 없음", tone: "bad" };
  if (git.unpushed > 0) return { text: `push 전 ${git.unpushed}개`, tone: "bad" };
  // The repository's own folder is on whatever branch it was left on.
  if (!git.worktree) return null;
  if (git.ahead === 0) return { text: "남은 커밋 없음", tone: "good" };
  return git.prKnown ? { text: "push 됨, MR 없음", tone: "warn" } : { text: "MR 확인 못 함", tone: "neutral" };
}

/**
 * Whether a finished session's worktree can go. `check`: its change request is merged, but the folder has
 * commits no remote has. They are the squashed ones or came after the merge, which this state cannot tell.
 */
export function removal(git: GitState | undefined, inUse: boolean): "yes" | "check" | "no" {
  if (!git?.isGit || !git.worktree || inUse || git.dirty !== false) return "no";
  if (git.pr?.state === "merged") return git.unpushed === 0 ? "yes" : "check";
  return git.ahead === 0 && git.unpushed === 0 && (git.pr === null || git.pr.state !== "open") ? "yes" : "no";
}

function folderState(git: Repo, finished: boolean, inUse: boolean): GitBadge {
  if (!git.worktree) return { text: "본 폴더", tone: "neutral" };
  if (finished && inUse) return { text: "다른 세션 사용", tone: "neutral" };
  const removable = finished ? removal(git, inUse) : "no";
  if (removable === "yes") return { text: "지울 수 있음", tone: "good" };
  if (removable === "check") return { text: "확인 후 삭제", tone: "warn" };
  return { text: "worktree 유지", tone: "neutral" };
}

/** An unfinished session still needs its worktree, whatever is in it. */
export function gitBadges(git: GitState | undefined, finished = true, inUse = false): GitBadges {
  if (!git) return { commit: { text: "확인 못 함", tone: "neutral" }, push: null, folder: null };
  if (!git.isGit) {
    return { commit: git.missing ? null : { text: "git 아님", tone: "neutral" }, push: null, folder: git.missing ? { text: "이미 정리됨", tone: "good" } : null };
  }
  return {
    commit:
      git.dirty === null
        ? { text: "확인 못 함", tone: "neutral" }
        : !git.dirty
          ? { text: "깨끗", tone: "good" }
          : git.worktree
            ? { text: "미커밋 있음", tone: "bad" }
            : { text: "본 폴더에 변경", tone: "warn" },
    push: pushState(git),
    folder: folderState(git, finished, inUse),
  };
}
