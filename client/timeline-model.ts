/** Pure logic of the session timeline and the project cards: days, filters, counts and the month grid. */

export type SessionState = "waiting" | "error" | "running" | "finished" | "open" | "archived";
export type StateFilter = "attention" | "open" | "archived";
export type Period = "today" | "7d" | "30d";

export interface SessionRow {
  key: string;
  hostId: string;
  agentId: string;
  title: string | null;
  provider: string;
  model: string | null;
  project: string;
  workspaceId: string | null;
  workspace: string | null;
  branch: string | null;
  labels: readonly string[];
  state: SessionState;
  /** An open session whose runtime has stopped, which the grid marks Closed. */
  closed: boolean;
  sub: boolean;
  background: boolean;
  createdAt: string;
  archivedAt: string | null;
  /** Moves with anything that happens to the session, also when its runtime stops. */
  updatedAt: string | null;
  /** When the session was last prompted, or created when it never was. Orders and dates the row. */
  at: string;
  /** When it last began to need attention, until it is opened. */
  attentionAt: string | null;
}

/** The fields read from a listed agent; the SDK's agent satisfies it. */
export interface ListedSession {
  id: string;
  title: string | null;
  provider: string;
  model: string | null;
  cwd: string;
  workspaceId?: string | null;
  status: string;
  labels: Record<string, string>;
  createdAt: string;
  updatedAt?: string;
  lastUserMessageAt: string | null;
  archivedAt?: string | null;
  requiresAttention?: boolean;
  attentionReason?: string | null;
  attentionTimestamp?: string | null;
  pendingPermissions: readonly unknown[];
  background?: boolean;
}

export interface ListedProject {
  projectName: string;
  workspaceName?: string | null;
  checkout?: { currentBranch?: string | null };
}

const PARENT_LABEL = "paseo.parent-agent-id";

/** Archiving comes first: an archived session keeps its old attention flags but needs nothing. */
function stateOf(agent: ListedSession): SessionState {
  if (agent.archivedAt) return "archived";
  if (agent.pendingPermissions.length > 0 || agent.attentionReason === "permission") return "waiting";
  if (agent.status === "error" || agent.attentionReason === "error") return "error";
  if (agent.status === "running" || agent.status === "initializing") return "running";
  return agent.requiresAttention ? "finished" : "open";
}

export function toSessionRow(hostId: string, agent: ListedSession, project: ListedProject | null | undefined): SessionRow {
  const state = stateOf(agent);
  return {
    key: `${hostId}/${agent.id}`,
    hostId,
    agentId: agent.id,
    title: agent.title,
    provider: agent.provider,
    model: agent.model,
    project: project?.projectName || agent.cwd.split("/").filter(Boolean).pop() || agent.cwd,
    workspaceId: agent.workspaceId ?? null,
    workspace: project?.workspaceName ?? null,
    branch: project?.checkout?.currentBranch ?? null,
    // Paseo keeps its own bookkeeping in labels too.
    labels: Object.entries(agent.labels).filter(([name]) => !name.startsWith("paseo")).flat(),
    state,
    closed: state === "open" && agent.status === "closed",
    sub: PARENT_LABEL in agent.labels,
    background: agent.background ?? false,
    createdAt: agent.createdAt,
    archivedAt: agent.archivedAt ?? null,
    updatedAt: agent.updatedAt ?? null,
    // Not `updatedAt`: archiving a session moves it, which would pile old sessions onto that day.
    at: agent.lastUserMessageAt ?? agent.createdAt,
    attentionAt: agent.requiresAttention ? (agent.attentionTimestamp ?? null) : null,
  };
}

/**
 * The workspace name when it says more than the project and title the row already shows. An unnamed
 * workspace is called after its branch, and a default branch says nothing.
 */
export function workspaceLabel({ workspace, project, title }: Pick<SessionRow, "workspace" | "project" | "title">): string | null {
  return workspace && ![project, title, "main", "master"].includes(workspace) ? workspace : null;
}

/**
 * Rows with the state the grid shows right now, by row key. The grid also knows of unanswered reply
 * cards and running subagents, which the session list does not carry.
 */
export function withLiveStates(rows: readonly SessionRow[], live: ReadonlyMap<string, string>): SessionRow[] {
  return rows.map((row) => {
    const status = row.state === "archived" ? undefined : live.get(row.key);
    if (status === undefined) return row;
    const closed = status === "closed";
    const state = (status === "idle" || closed ? "open" : status) as SessionState;
    return state === row.state && closed === row.closed ? row : { ...row, state, closed };
  });
}

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** The yyyy-mm-dd day of a time in this device's time zone. */
export function dayKey(time: string | number): string {
  return keyOf(new Date(time));
}

/** Noon, so a daylight saving change never moves the date. */
export function dayDate(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

export function shiftDay(day: string, by: number): string {
  const date = dayDate(day);
  date.setDate(date.getDate() + by);
  return keyOf(date);
}

/** `month` is yyyy-mm. */
export function shiftMonth(month: string, by: number): string {
  const date = dayDate(`${month}-01`);
  date.setMonth(date.getMonth() + by);
  return keyOf(date).slice(0, 7);
}

/** The month as Sunday-first weeks; null pads the days of the neighbouring months. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = dayDate(`${month}-01`);
  const cells: (string | null)[] = Array.from({ length: first.getDay() }, () => null);
  for (let day = `${month}-01`; day.startsWith(month); day = shiftDay(day, 1)) cells.push(day);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

export interface TimelineFilters {
  host: string | null;
  project: string | null;
  provider: string | null;
  state: StateFilter | null;
  session: "main" | "sub" | null;
  showBackground: boolean;
  period: Period | null;
  /** A day picked in the calendar; it replaces the period. */
  day: string | null;
}

export type Facet = "host" | "project" | "provider" | "state" | "session" | "background" | "date";

const PERIOD_DAYS: Record<Period, number> = { today: 1, "7d": 7, "30d": 30 };
/** The first day of a period that ends today. */
const periodStart = (today: string, period: Period) => shiftDay(today, 1 - PERIOD_DAYS[period]);
const ATTENTION: readonly SessionState[] = ["waiting", "error", "finished"];

export function inState(row: SessionRow, filter: StateFilter): boolean {
  if (filter === "attention") return ATTENTION.includes(row.state);
  return filter === "archived" ? row.state === "archived" : row.state !== "archived";
}

/**
 * Rows that pass every filter but `except`. Each control counts within the rows the other controls
 * leave, so its numbers say what choosing it would show.
 */
export function filterRows(rows: readonly SessionRow[], filters: TimelineFilters, today: string, except?: Facet): SessionRow[] {
  const { host, project, provider, state, session, showBackground, period, day } = filters;
  const from = period === null ? null : periodStart(today, period);
  return rows.filter((row) => {
    if (except !== "host" && host !== null && row.hostId !== host) return false;
    if (except !== "project" && project !== null && row.project !== project) return false;
    if (except !== "provider" && provider !== null && row.provider !== provider) return false;
    if (except !== "state" && state !== null && !inState(row, state)) return false;
    if (except !== "session" && session !== null && row.sub !== (session === "sub")) return false;
    if (except !== "background" && !showBackground && row.background) return false;
    if (except === "date" || (day === null && from === null)) return true;
    const rowDay = dayKey(row.at);
    return day !== null ? rowDay === day : rowDay >= from!;
  });
}

export function countBy(rows: readonly SessionRow[], keyOfRow: (row: SessionRow) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(keyOfRow(row), (counts.get(keyOfRow(row)) ?? 0) + 1);
  return counts;
}

/** Names in the order of their newest row, latest first. */
export function namesByLatest(rows: readonly SessionRow[], nameOf: (row: SessionRow) => string): string[] {
  const latest = new Map<string, number>();
  for (const row of rows) latest.set(nameOf(row), Math.max(latest.get(nameOf(row)) ?? 0, Date.parse(row.at)));
  return [...latest].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

const RECENT_SESSIONS = 3;
/** The states a project card counts, most urgent first. */
export const CARD_STATES = ["waiting", "error", "running", "finished"] as const satisfies readonly SessionState[];

export interface ProjectCard {
  name: string;
  hostIds: string[];
  counts: ReadonlyMap<SessionState, number>;
  /** Archived ones included, as in the timeline the card opens. */
  sessions: number;
  /** Workspaces with a session that is not archived. */
  workspaces: number;
  at: string;
  /** Newest first, one per workspace: a workspace's sessions often share one title. */
  recent: SessionRow[];
}

export const needsAttention = (card: ProjectCard) => ATTENTION.some((state) => card.counts.has(state));

export type ProjectSort = "attention" | "recent" | "name" | "sessions";

const byLatest = (a: ProjectCard, b: ProjectCard) => Date.parse(b.at) - Date.parse(a.at) || a.name.localeCompare(b.name);
const PROJECT_ORDER: Record<ProjectSort, (a: ProjectCard, b: ProjectCard) => number> = {
  attention: (a, b) => Number(needsAttention(b)) - Number(needsAttention(a)) || byLatest(a, b),
  recent: byLatest,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  sessions: (a, b) => b.sessions - a.sessions || byLatest(a, b),
};

export function sortProjects(cards: readonly ProjectCard[], sort: ProjectSort): ProjectCard[] {
  return [...cards].sort(PROJECT_ORDER[sort]);
}

export type ProjectState = "attention" | "running" | "open";

export interface ProjectFilters {
  /** `open`: the project has a session that is not archived. */
  state: ProjectState | null;
  /** When the project was last prompted. */
  period: Period | null;
}

export function inProjectState(card: ProjectCard, state: ProjectState): boolean {
  if (state === "attention") return needsAttention(card);
  return state === "running" ? card.counts.has("running") : card.sessions > (card.counts.get("archived") ?? 0);
}

/** Cards that pass every filter but `except`, whose control counts within the rest. */
export function filterProjects(cards: readonly ProjectCard[], { state, period }: ProjectFilters, today: string, except?: "state"): ProjectCard[] {
  return cards.filter(
    (card) =>
      (except === "state" || state === null || inProjectState(card, state)) && (period === null || dayKey(card.at) >= periodStart(today, period)),
  );
}

/** One card per project name. */
export function projectCards(rows: readonly SessionRow[]): ProjectCard[] {
  const projects = new Map<string, SessionRow[]>();
  for (const row of [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key))) {
    const bucket = projects.get(row.project);
    if (bucket) bucket.push(row);
    else projects.set(row.project, [row]);
  }
  const workspaceOf = (row: SessionRow) => (row.workspaceId === null ? row.key : `${row.hostId}/${row.workspaceId}`);
  return [...projects].map(([name, sessions]): ProjectCard => {
    const recent = new Map<string, SessionRow>();
    for (const row of sessions) if (!row.sub && !recent.has(workspaceOf(row))) recent.set(workspaceOf(row), row);
    return {
      name,
      hostIds: [...new Set(sessions.map((row) => row.hostId))],
      counts: countBy(sessions, (row) => row.state) as Map<SessionState, number>,
      sessions: sessions.length,
      workspaces: new Set(sessions.filter((row) => row.workspaceId !== null && row.state !== "archived").map(workspaceOf)).size,
      at: sessions[0]!.at,
      recent: [...recent.values()].slice(0, RECENT_SESSIONS),
    };
  });
}

/** No session in the last 30 days, and nothing running or waiting for the user. */
export function isOldProject(card: ProjectCard, today: string): boolean {
  return dayKey(card.at) < periodStart(today, "30d") && !CARD_STATES.some((state) => card.counts.has(state));
}

export type TimelineItem =
  | { type: "day"; key: string; day: string; count: number }
  /** Heads the sessions with a live prompt cache when they are sorted first. */
  | { type: "cache"; key: string; count: number }
  | { type: "session"; key: string; row: SessionRow; last: boolean };

const sessionItems = (rows: readonly SessionRow[]) =>
  rows.map((row, index): TimelineItem => ({ type: "session", key: row.key, row, last: index === rows.length - 1 }));

/**
 * Newest first, with a header before each day. `last` marks where a group's rail ends. `cached` rows
 * come before the days, in the order given.
 */
export function timelineItems(rows: readonly SessionRow[], cached: readonly SessionRow[] = []): TimelineItem[] {
  const sorted = [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key));
  const days = new Map<string, SessionRow[]>();
  for (const row of sorted) {
    const day = dayKey(row.at);
    const bucket = days.get(day);
    if (bucket) bucket.push(row);
    else days.set(day, [row]);
  }
  const head: TimelineItem[] = cached.length > 0 ? [{ type: "cache", key: "cache", count: cached.length }, ...sessionItems(cached)] : [];
  return head.concat([...days].flatMap(([day, sessions]): TimelineItem[] => [
    { type: "day", key: `day:${day}`, day, count: sessions.length },
    ...sessionItems(sessions),
  ]));
}
