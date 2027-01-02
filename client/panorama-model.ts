/** Pure logic of a project's Panorama: which sessions belong to it and where its work stands. */
import type { Notes } from "../shared/notes";
import { awaitsUser, buildThreads, isSameRequest, type Member, type Thread } from "./threads.ts";
import type { SessionRow } from "./timeline-model";
import { actionOf, nameOf, type TodoItem, type TodoSection } from "./todo-model.ts";

/** A repository's address without scheme, user and `.git`, from a remote or from a change request in it. */
export const repoOf = (url: string): string =>
  url
    .trim()
    // A port is not part of it: SSH and the web page have different ones.
    .replace(/^(\w+:\/\/[^/:]+(?::[^/@]*@[^/:]+)?):\d+(?=\/)/, "$1")
    .replace(/^\w+:\/\//, "")
    .replace(/^[^@/]+@/, "")
    .replace(":", "/")
    .replace(/(\/-)?\/(merge_requests|pull)\/\d+.*$/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .toLowerCase();

/**
 * Tells the sessions of a project, which is a project name as on the cards. The repository decides: the
 * one of the change request a session works on, then its folder's. Without either, as when its worktree
 * is gone, its project name does.
 */
export function projectFinder(rows: readonly SessionRow[], { notes, git, mrs }: Pick<Notes, "notes" | "git" | "mrs">): (project: string) => (row: SessionRow) => boolean {
  const remoteOf = ({ agentId }: SessionRow) => {
    const state = git[agentId];
    return state?.isGit && state.remote ? repoOf(state.remote) : null;
  };
  const repos = new Map<string, Set<string>>();
  for (const row of rows) {
    const remote = remoteOf(row);
    if (remote) repos.set(row.project, (repos.get(row.project) ?? new Set()).add(remote));
  }
  const known = new Set([...repos.values()].flatMap((own) => [...own]));
  const repoOfRow = (row: SessionRow) => {
    const request = mrs[notes[row.agentId]?.target ?? ""];
    const target = request ? repoOf(request.url) : null;
    // A repository no project has open would hide the session everywhere.
    return target !== null && known.has(target) ? target : remoteOf(row);
  };
  return (project) => {
    const own = repos.get(project);
    return (row) => {
      const repo = repoOfRow(row);
      return repo === null ? row.project === project : (own?.has(repo) ?? false);
    };
  };
}

/** Whether a session gives its project a Panorama: it has a note and the dashboard lists it. */
export const isNoted = (row: SessionRow, { notes, hidden }: Pick<Notes, "notes" | "hidden">): boolean =>
  row.state !== "archived" && !row.sub && !row.background && notes[row.agentId] !== undefined && !hidden.includes(row.agentId);

/** `mine`: the user's turn. `later`: what can follow once something before it is done. */
export type StepState = "approval" | "error" | "mine" | "conflict" | "waiting" | "running" | "same" | "done" | "later";

export interface Step {
  key: string;
  /** The session it opens. */
  item: TodoItem;
  state: StepState;
  title: string;
  detail: string;
  /** Whether it follows from the step before it. The others only stand beside each other. */
  follows: boolean;
}

/** One piece of work from left to right. */
export interface Lane {
  key: string;
  name: string;
  mr: Thread["mr"];
  steps: Step[];
}

export interface Snapshot {
  /** The first thing the user can do. */
  resume: TodoItem | null;
  lanes: Lane[];
  finished: TodoItem[];
  unwritten: TodoItem[];
}

/** The dashboard's order. */
const ORDER: readonly TodoSection[] = ["now", "reply", "self", "waiting", "stuck"];

/** More about what to do. An old note is shown as the one before. */
export function detailOf({ note, outdated }: TodoItem): string {
  if (!note) return "";
  return outdated ? note.state && `이전 요약: ${note.state}` : note.todo || note.state;
}

function stateOf({ item, section, role }: Member): StepState {
  if (role === "next") return "waiting";
  if (role !== "own") return role;
  // An error the user has opened is no longer pressing, so its note decides.
  if (section === "now" && item.row.state === "waiting") return "approval";
  if (section === "now" && item.row.state === "error") return "error";
  return section === "waiting" ? "waiting" : "mine";
}

/** What keeps a `next` session from going on. The thread names it only by its label. */
function blockerOf({ item, after }: Member) {
  const label = after.find(({ blocks }) => blocks)?.label;
  return item.note?.after.find((one) => one.blocks && one.label === label);
}

function laneOf({ key, mr, members, unlocks }: Thread, git: Notes["git"]): Lane {
  const ids = new Set(members.map(({ item }) => item.row.agentId));
  /** The `next` sessions by what they wait for in this lane: the change request, or a session. */
  const waiting = new Map<string, Member[]>();
  const first: Member[] = [];
  for (const member of members) {
    const ref = member.role === "next" ? blockerOf(member)?.ref : undefined;
    const place = ref !== undefined && (key === `mr:${ref}` ? key : ids.has(ref) ? ref : null);
    if (place) waiting.set(place, [...(waiting.get(place) ?? []), member]);
    else first.push(member);
  }

  // A folder can be on another branch than the one its session works on, so only the thread's own request counts.
  const conflict = mr !== null && members.some(({ item }) => {
    const state = git[item.row.agentId];
    return state?.isGit === true && state.pr?.state === "open" && state.pr.conflict && isSameRequest(state.pr.url, mr.url);
  });
  // The request has one conflict however many sessions work on it, so one of them shows it.
  const own = first.filter(({ role }) => role === "own");
  const inConflict = conflict ? (own.find((member) => stateOf(member) === "mine") ?? own.find((member) => stateOf(member) === "waiting")) : undefined;

  const later = (item: TodoItem, label: string, follows: boolean): Step => ({ key: `${item.row.key}:${label}`, item, state: "later", title: label, detail: "", follows });
  /** A session, then what waits for it. */
  const stepsOf = (member: Member, inLane: boolean, follows: boolean): Step[] => {
    const { item, role, after } = member;
    const rest = after.filter(({ blocks }) => !blocks);
    return [
      {
        key: item.row.key,
        item,
        state: inLane ? "later" : member === inConflict ? "conflict" : stateOf(member),
        title: role === "done" ? nameOf(item) : actionOf(item),
        detail: blockerOf(member)?.label ?? detailOf(item),
        follows,
      },
      ...rest.map(({ label }, index) => later(item, label, index === 0)),
      ...(waiting.get(item.row.agentId) ?? []).flatMap((next, index) => stepsOf(next, true, rest.length === 0 && index === 0)),
    ];
  };
  const done = first.filter(({ role }) => role === "done");
  const active = first.filter(({ role }) => role !== "done");
  const held = waiting.get(key) ?? [];
  return {
    key,
    mr,
    name: mr?.title || nameOf(members[0]!.item),
    steps: [
      ...[...done, ...active].flatMap((member) => stepsOf(member, false, false)),
      ...held.flatMap((member, index) => stepsOf(member, true, index === 0)),
      ...unlocks.map(({ label, item }, index) => later(item, label, held.length === 0 && index === 0)),
    ],
  };
}

/** The open change request a running session works on. Its thread has one only while someone else is not done with it. */
function requestOf({ row, note }: TodoItem, { git, mrs }: Pick<Notes, "git" | "mrs">): Lane["mr"] {
  const request = note ? mrs[note.target] : undefined;
  if (!note || !request?.open) return null;
  const state = git[row.agentId];
  const title = state?.isGit && state.pr && isSameRequest(state.pr.url, request.url) ? state.pr.title : "";
  return { label: `${request.url.includes("/pull/") ? "#" : "!"}${note.target.split(" ").at(-1)}`, url: request.url, title };
}

/** `board` holds every project, as work can wait for a session of another one. */
export function projectSnapshot(
  board: ReadonlyMap<TodoSection, readonly TodoItem[]>,
  notes: Pick<Notes, "git" | "mrs">,
  belongs: (row: SessionRow) => boolean,
): Snapshot {
  const own = (section: TodoSection) => (board.get(section) ?? []).filter(({ row }) => belongs(row));
  const rank = (thread: Thread) => (awaitsUser(thread) ? -1 : ORDER.indexOf(thread.section));
  const threads = buildThreads(board, notes)
    .filter(({ members }) => members.some(({ item }) => belongs(item.row)))
    .sort((a, b) => rank(a) - rank(b));
  const threaded = new Set(threads.flatMap(({ members }) => members.map(({ item }) => item.row.key)));
  const running = own("running")
    .filter(({ row }) => !threaded.has(row.key))
    .map((item): Lane => {
      const mr = requestOf(item, notes);
      const step: Step = { key: item.row.key, item, state: "running", title: actionOf(item), detail: detailOf(item), follows: false };
      return { key: `running:${item.row.key}`, mr, name: mr?.title || nameOf(item), steps: [step] };
    });
  const awaiting = threads.filter(awaitsUser).length;
  const lanes = threads.map((thread) => laneOf(thread, notes.git));
  const ready = threads
    .flatMap(({ members }) => members)
    .filter(({ item, role, section }) => role === "own" && section !== "waiting" && belongs(item.row));
  // A session whose note is still being rewritten cannot say what to do.
  const first = ready.find((member) => (member.item.note && !member.item.outdated) || ["approval", "error"].includes(stateOf(member))) ?? ready[0];
  return {
    resume: first?.item ?? null,
    lanes: [...lanes.slice(0, awaiting), ...running, ...lanes.slice(awaiting)],
    finished: own("close").filter(({ row }) => !threaded.has(row.key)),
    unwritten: own("unwritten"),
  };
}
