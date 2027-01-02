/** Pure logic that joins sessions doing one piece of work into threads and orders them by what waits for what. */
import type { Notes } from "../shared/notes";
import { matchesQuery } from "./search.ts";
import type { SessionRow } from "./timeline-model";
import type { TodoItem, TodoSection } from "./todo-model";

/**
 * `own`: has something left of its own. `next`: waits until the thread's work is done. `same`: another
 * session does its work now. `done`: finished, listed so the thread is whole.
 */
export type Role = "own" | "running" | "next" | "same" | "done";

export interface Member {
  item: TodoItem;
  section: TodoSection;
  role: Role;
  /** What still has to end before this session can go on. */
  after: { label: string; blocks: boolean }[];
}

export interface Thread {
  key: string;
  /** The open change request it is about. */
  mr: { label: string; url: string; title: string } | null;
  members: Member[];
  section: TodoSection;
  /** Work of sessions elsewhere that can start once this is done. */
  unlocks: { label: string; item: TodoItem }[];
}

const UNFINISHED: readonly TodoSection[] = ["now", "reply", "self", "waiting", "stuck"];
const ROLES: readonly Role[] = ["own", "running", "next", "same", "done"];

/** Paseo and the notes can write the same address with another scheme. */
export const isSameRequest = (a: string, b: string): boolean => a.replace(/^https?:/, "").toLowerCase() === b.replace(/^https?:/, "").toLowerCase();

export function buildThreads(board: ReadonlyMap<TodoSection, readonly TodoItem[]>, { git, mrs }: Pick<Notes, "git" | "mrs">): Thread[] {
  const placed = new Map<string, { item: TodoItem; section: TodoSection; order: number }>();
  for (const section of [...UNFINISHED, "running", "close"] as const) {
    for (const item of board.get(section) ?? []) placed.set(item.row.agentId, { item, section, order: placed.size });
  }
  // A session whose note is being rewritten has no card, but what waits for it still waits.
  const unwritten = new Set((board.get("unwritten") ?? []).map(({ row }) => row.agentId));
  const unfinished = (id: string) => {
    const section = placed.get(id)?.section;
    return unwritten.has(id) || (section !== undefined && section !== "close");
  };
  /** What the note says about other sessions. Work that went on since may have changed it, but not its change request. */
  const relations = ({ row, note, outdated }: TodoItem) => {
    if (!note || outdated) return { same: null, after: [] };
    return {
      same: note.same && note.same !== row.agentId && unfinished(note.same) ? note.same : null,
      after: note.after.filter(({ ref }) => ref !== row.agentId && ref !== note.target && (mrs[ref]?.open ?? unfinished(ref))),
    };
  };

  const mrKey = (ref: string) => `mr:${ref}`;
  /** The open change requests somebody here works on, with the session that comes first. */
  const own = new Map<string, string>();
  for (const [id, { item, section }] of placed) {
    const target = item.note?.target;
    if (UNFINISHED.includes(section) && target && mrs[target]?.open && !own.has(mrKey(target))) own.set(mrKey(target), id);
  }

  /** The session this one waits for or left its work to. */
  const leadsTo = (id: string): string | undefined => {
    const place = placed.get(id);
    if (!place) return undefined;
    const { same, after } = relations(place.item);
    const ref = same ?? after.find(({ blocks }) => blocks)?.ref;
    return ref === undefined ? undefined : mrs[ref] ? own.get(mrKey(ref)) : ref;
  };
  /** One session of each circle, whose relations are dropped so that somebody can go on. */
  const free = new Set<string>();
  for (const start of placed.keys()) {
    const path: string[] = [];
    for (let id: string | undefined = start; id !== undefined && !free.has(id); id = leadsTo(id)) {
      if (path.includes(id)) {
        const circle = path.slice(path.indexOf(id));
        free.add(circle.reduce((first, other) => (placed.get(other)!.order < placed.get(first)!.order ? other : first)));
        break;
      }
      path.push(id);
    }
  }
  const relationsOf = (id: string) => {
    const place = placed.get(id);
    return !place || free.has(id) ? { same: null, after: [] } : relations(place.item);
  };

  /** The thread a session belongs to. */
  const keyOf = (id: string): string => {
    const target = placed.get(id)?.item.note?.target;
    if (target && own.has(mrKey(target))) return mrKey(target);
    const { same, after } = relationsOf(id);
    if (same) return keyOf(same);
    const first = after.find(({ blocks }) => blocks);
    if (!first) return `session:${id}`;
    if (mrs[first.ref]) return own.has(mrKey(first.ref)) ? mrKey(first.ref) : `session:${id}`;
    return keyOf(first.ref);
  };

  const threads = new Map<string, Member[]>();
  for (const [id, { item, section }] of placed) {
    const { same, after } = relationsOf(id);
    // An agent that cannot go on without the user comes first, whatever its note says.
    const stopped = section === "now" && (item.row.state === "waiting" || item.row.state === "error");
    const role: Role =
      section === "close" ? "done"
      : section === "running" ? "running"
      : stopped ? "own"
      : same ? "same"
      : after.some(({ blocks }) => blocks) ? "next"
      : "own";
    const key = keyOf(id);
    threads.set(key, [...(threads.get(key) ?? []), { item, section, role, after: after.map(({ label, blocks }) => ({ label, blocks })) }]);
  }

  /** The sessions that cannot go on, or not all the way, before a thread is done. */
  const holdsUp = new Map<string, { label: string; item: TodoItem; elsewhere: boolean }[]>();
  for (const [id, { item, section }] of placed) {
    if (section === "close") continue;
    for (const { ref, label } of relationsOf(id).after) {
      const key = mrs[ref] ? mrKey(ref) : keyOf(ref);
      if (key !== `session:${id}`) holdsUp.set(key, [...(holdsUp.get(key) ?? []), { label, item, elsewhere: keyOf(id) !== key }]);
    }
  }

  const orderOf = (member: Member) => placed.get(member.item.row.agentId)!.order;
  return [...threads]
    .filter(([, members]) => members.some(({ section }) => UNFINISHED.includes(section)))
    .map(([key, members]): Thread => {
      const sorted = [...members].sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || orderOf(a) - orderOf(b));
      const ref = key.startsWith("mr:") ? key.slice(3) : null;
      const number = ref?.split(" ").at(-1);
      const url = ref ? (mrs[ref]?.url ?? "") : "";
      const request = members.flatMap(({ item }) => {
        const state = git[item.row.agentId];
        return state?.isGit && state.pr && isSameRequest(state.pr.url, url) ? [state.pr] : [];
      })[0];
      const lead = sorted.find(({ section }) => UNFINISHED.includes(section))!;
      return {
        key,
        mr: ref ? { label: `${url.includes("/pull/") ? "#" : "!"}${number}`, url, title: request?.title ?? "" } : null,
        members: sorted,
        // Something to do decides; a thread that only waits is waiting.
        unlocks: (holdsUp.get(key) ?? []).filter(({ elsewhere }) => elsewhere),
        section: UNFINISHED.find((section) => sorted.some((member) => member.section === section && member.role === "own")) ?? (lead.role === "next" ? "waiting" : lead.section),
      };
    })
    .sort((a, b) => {
      const urgent = Number(b.section === "now") - Number(a.section === "now");
      // Cache order stays as it is; elsewhere the work that holds up most sessions comes first.
      const blocking = a.section === "now" ? 0 : (holdsUp.get(b.key)?.length ?? 0) - (holdsUp.get(a.key)?.length ?? 0);
      return urgent || blocking || Math.min(...a.members.map(orderOf)) - Math.min(...b.members.map(orderOf));
    });
}

/** Whether one of its agents waits for an approval or an answer. Such a thread is always `now`. */
export const awaitsUser = ({ members }: Pick<Thread, "members">): boolean => members.some(({ item }) => item.row.state === "waiting");

export type Flag = "unread" | "important" | "pinned" | "uncommitted" | "unpushed" | "closed";

/** What a session is searched and filtered by. */
export interface Facts {
  row: SessionRow;
  words: readonly (string | null | undefined)[];
  flags: ReadonlySet<Flag>;
}

export interface BoardFilter {
  query: string;
  host: string | null;
  project: string | null;
  flags: readonly Flag[];
}

export function matches({ row, words, flags }: Facts, filter: BoardFilter): boolean {
  if (filter.host !== null && row.hostId !== filter.host) return false;
  if (filter.project !== null && row.project !== filter.project) return false;
  return filter.flags.every((flag) => flags.has(flag)) && matchesQuery(filter.query, words);
}

/** Cards in columns, each next one where there is most room, so the order reads from the top. */
export function intoColumns<Item>(items: readonly Item[], count: number, sizeOf: (item: Item) => number): Item[][] {
  const columns = Array.from({ length: count }, (): { items: Item[]; size: number } => ({ items: [], size: 0 }));
  for (const item of items) {
    const column = columns.reduce((least, next) => (next.size < least.size ? next : least));
    column.items.push(item);
    column.size += sizeOf(item);
  }
  return columns.map(({ items }) => items);
}
