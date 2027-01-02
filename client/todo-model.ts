/** Pure logic of the to-do board: which sessions it lists, where, and whether their notes still hold. */
import { compareLoss, type CacheLeft } from "./cache-model.ts";
import type { Note, Notes } from "../shared/notes";
import { dayKey, type SessionRow } from "./timeline-model.ts";

/**
 * `now`: an agent is blocked or a prompt cache is about to be lost. `reply`: an answer is all it takes.
 * `self`: the user has something to do first. `stuck`: a to-do left alone for days.
 */
export type TodoSection = "now" | "reply" | "self" | "waiting" | "stuck" | "close" | "running" | "unwritten";

export interface TodoItem {
  row: SessionRow;
  note: Note | null;
  /** The session went on after its note was written. */
  outdated: boolean;
}

/** To-dos the user has seen and left for this long are listed apart. */
const STUCK_MS = 2 * 86_400_000;
const NEEDS_USER = { waiting: 0, error: 1 } as const;
/** An error the user has opened is no longer pressing. */
const needsUser = (row: SessionRow): row is SessionRow & { state: keyof typeof NEEDS_USER } =>
  row.state === "waiting" || (row.state === "error" && row.attentionAt !== null);

export function isOutdated(note: Note, row: SessionRow): boolean {
  return note.at !== row.at || row.state === "running" || (row.attentionAt !== null && Date.parse(row.attentionAt) > Date.parse(note.readAt));
}

/** The session's own title, as the grid shows it, when its note calls it something else. */
export const titleBeside = ({ row, note }: Pick<TodoItem, "row" | "note">): string | null =>
  note?.name && row.title?.trim() && row.title.trim() !== note.name.trim() ? row.title.trim() : null;

export const nameOf = ({ row, note }: Pick<TodoItem, "row" | "note">): string => note?.name || row.title || "이름 없는 세션";

/** What to do next, from the note while it holds. */
export function actionOf(item: TodoItem): string {
  const { row, note, outdated } = item;
  if (note && !outdated) return note.action || nameOf(item);
  if (row.state === "waiting") return "세션을 열어 승인하거나 답해 주십시오.";
  if (row.state === "error") return "세션을 열어 오류를 확인해 주십시오.";
  return row.state === "running" ? "지금 작업 중" : "요약을 준비하고 있습니다.";
}

export const isImportant = ({ note, outdated }: TodoItem): boolean => note !== null && !outdated && note.important;

function sectionOf({ row, note, outdated }: TodoItem, pinned: boolean, cached: boolean, now: number): TodoSection {
  if (needsUser(row)) return "now";
  if (row.state === "running") return "running";
  const unread = row.state === "finished";
  if (!note || outdated) return unread ? (cached ? "now" : "self") : "unwritten";
  if (note.section !== "todo") return note.section;
  if (cached) return "now";
  if (!unread && !pinned && now - Date.parse(row.at) > STUCK_MS) return "stuck";
  return note.reply ? "reply" : "self";
}

/**
 * Every open session by section, most pressing first: what blocks the agent, then the caches with most
 * to lose as in the timeline, then important notes, pinned sessions and the latest. `allClosed` adds
 * the closed sessions it leaves out otherwise, so they are the ones the grid counts.
 */
export function todoBoard(
  rows: readonly SessionRow[],
  { notes, hidden }: Pick<Notes, "notes" | "hidden">,
  isPinned: (row: SessionRow) => boolean,
  cacheOf: (row: SessionRow) => CacheLeft | undefined,
  now: number,
  allClosed = false,
): Map<TodoSection, TodoItem[]> {
  const leftOut = new Set(hidden);
  const board = new Map<TodoSection, TodoItem[]>();
  for (const row of rows) {
    if (row.state === "archived") continue;
    // Subagents, background sessions and hidden ones show only while they cannot go on without the user.
    const added = allClosed && row.closed && !row.background;
    if (!needsUser(row) && !added && (row.sub || row.background || leftOut.has(row.agentId))) continue;
    const note = notes[row.agentId] ?? null;
    const item = { row, note, outdated: note !== null && isOutdated(note, row) };
    const section = sectionOf(item, isPinned(row), cacheOf(row) !== undefined, now);
    board.set(section, [...(board.get(section) ?? []), item]);
  }
  const blocks = ({ row }: TodoItem) => (needsUser(row) ? NEEDS_USER[row.state] : 2);
  const matters = (item: TodoItem) => Number(isImportant(item)) * 2 + Number(isPinned(item.row));
  for (const items of board.values()) {
    items.sort(
      (a, b) => blocks(a) - blocks(b) || compareLoss(cacheOf(a.row), cacheOf(b.row)) || matters(b) - matters(a) || b.row.at.localeCompare(a.row.at),
    );
  }
  return board;
}

/** A finished session the tidying session was asked to archive from the dashboard. */
export interface CleanupRequest {
  /** Row key of the session that tidies up. */
  closer: string;
  /** Its last prompt before the request. Null when it was not listed. */
  closerAt: string | null;
  sentAt: number;
}

/** Releases a request whose end cannot be seen, such as when the host went away. */
const CLEANUP_LIMIT_MS = 3_600_000;

/**
 * Whether the tidying session is done with a request. Those it archived are gone by then, so what is
 * left it chose not to close. Waiting counts as done: it often ends by asking about what is left.
 */
export function cleanupEnded({ closerAt, sentAt }: CleanupRequest, closer: SessionRow | undefined, now: number): boolean {
  if (now - sentAt >= CLEANUP_LIMIT_MS) return true;
  return closer !== undefined && closerAt !== null && closer.at !== closerAt && closer.state !== "running";
}

const folderKey = (hostId: string, cwd: string) => `${hostId}:${cwd}`;

/** The folders of sessions that are not finished. Their worktrees must stay. */
export function foldersInUse(
  rows: readonly SessionRow[],
  finished: readonly TodoItem[],
  git: Notes["git"],
): (row: SessionRow) => boolean {
  const done = new Set(finished.map(({ row }) => row.key));
  const used = new Set<string>();
  for (const row of rows) {
    const state = git[row.agentId];
    // A subagent that rests goes with its parent.
    if (row.state === "archived" || done.has(row.key) || (row.sub && row.state !== "running") || !state?.isGit) continue;
    used.add(folderKey(row.hostId, state.cwd));
  }
  return (row) => {
    const state = git[row.agentId];
    return state?.isGit === true && used.has(folderKey(row.hostId, state.cwd));
  };
}

export type TextPart = { text: string; url: string | null };

/** Splits a note into plain text and its Markdown links. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index), url: null });
    parts.push({ text: match[1]!, url: match[2]! });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), url: null });
  return parts;
}

/** How long ago a session was last prompted. */
export function promptedText(at: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return "방금 지시";
  const hours = Math.floor(minutes / 60);
  return `${[hours > 0 && `${hours}시간`, minutes % 60 > 0 && `${minutes % 60}분`].filter(Boolean).join(" ")} 전 지시`;
}

/** The time of day, with the date before it unless it is today. */
export function shortTime(at: string, now: number): string {
  const date = new Date(at);
  const time = [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
  return dayKey(at) === dayKey(now) ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}
