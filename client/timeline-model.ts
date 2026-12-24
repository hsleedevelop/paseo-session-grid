/** Pure logic of the session timeline: which day a session falls on, filters, counts and the month grid. */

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
  workspace: string | null;
  branch: string | null;
  labels: readonly string[];
  state: SessionState;
  sub: boolean;
  background: boolean;
  createdAt: string;
  archivedAt: string | null;
  /** When the session was last prompted, or created when it never was. Orders and dates the row. */
  at: string;
}

/** The fields read from a listed agent; the SDK's agent satisfies it. */
export interface ListedSession {
  id: string;
  title: string | null;
  provider: string;
  model: string | null;
  cwd: string;
  status: string;
  labels: Record<string, string>;
  createdAt: string;
  lastUserMessageAt: string | null;
  archivedAt?: string | null;
  requiresAttention?: boolean;
  attentionReason?: string | null;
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
  return {
    key: `${hostId}/${agent.id}`,
    hostId,
    agentId: agent.id,
    title: agent.title,
    provider: agent.provider,
    model: agent.model,
    project: project?.projectName || agent.cwd.split("/").filter(Boolean).pop() || agent.cwd,
    workspace: project?.workspaceName ?? null,
    branch: project?.checkout?.currentBranch ?? null,
    // Paseo keeps its own bookkeeping in labels too.
    labels: Object.entries(agent.labels).filter(([name]) => !name.startsWith("paseo")).flat(),
    state: stateOf(agent),
    sub: PARENT_LABEL in agent.labels,
    background: agent.background ?? false,
    createdAt: agent.createdAt,
    archivedAt: agent.archivedAt ?? null,
    // Not `updatedAt`: archiving a session moves it, which would pile old sessions onto that day.
    at: agent.lastUserMessageAt ?? agent.createdAt,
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
    const state = (status === "idle" || status === "closed" ? "open" : status) as SessionState;
    return state === row.state ? row : { ...row, state };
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
  const from = period === null ? null : shiftDay(today, 1 - PERIOD_DAYS[period]);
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

export type TimelineItem =
  | { type: "day"; key: string; day: string; count: number }
  | { type: "session"; key: string; row: SessionRow; last: boolean };

/** Newest first, with a header before each day. `last` marks where a day's rail ends. */
export function timelineItems(rows: readonly SessionRow[]): TimelineItem[] {
  const sorted = [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key));
  const days = new Map<string, SessionRow[]>();
  for (const row of sorted) {
    const day = dayKey(row.at);
    const bucket = days.get(day);
    if (bucket) bucket.push(row);
    else days.set(day, [row]);
  }
  return [...days].flatMap(([day, sessions]): TimelineItem[] => [
    { type: "day", key: `day:${day}`, day, count: sessions.length },
    ...sessions.map((row, index): TimelineItem => ({ type: "session", key: row.key, row, last: index === sessions.length - 1 })),
  ]);
}
