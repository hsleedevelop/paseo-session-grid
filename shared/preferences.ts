import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const choice = <T extends string>(values: readonly [T, ...T[]]) => z.enum(values).nullable().catch(null);

/** Orders a list by prompt cache, over its own sort; null is off. */
const cacheSort = choice(["low", "high", "loss"]);

/** The grid's last filter, sort, grouping, density and view (grid, lobby, projects, a project's panorama, timeline, pinboard or dashboard) choices, kept on each device. */
export const GRID_PREFERENCES = defineSettings({
  id: "grid-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    host: z.string().nullable().catch(null),
    kind: choice(["chat", "terminal"]),
    session: choice(["main", "sub"]),
    status: choice(["waiting", "running", "finished", "error"]),
    showIdle: z.boolean().catch(false),
    showClosed: z.boolean().catch(false),
    provider: z.string().nullable().catch(null),
    sort: z.enum(["status", "recent", "created", "name"]).catch("status"),
    cacheSort,
    group: z.enum(["none", "project", "host"]).catch("none"),
    density: z.enum(["simple", "standard", "detailed"]).catch("standard"),
    /** The session timeline, shown in place of the grid or lobby. */
    timeline: z.boolean().catch(false),
    /** The project cards, shown in place of the grid or lobby. */
    projects: z.boolean().catch(false),
    /** The project whose Panorama is shown in place of the grid or lobby. */
    panorama: z.string().nullable().catch(null),
    /** The pinned sessions, shown in place of the grid or lobby. */
    pinboard: z.boolean().catch(false),
    /** What each session needs, shown in place of the grid or lobby. */
    dashboard: z.boolean().catch(false),
    lobby: z.boolean().catch(false),
    lobbyLayout: z.enum(["rooms", "floors"]).catch("rooms"),
  }),
});

/**
 * This device's copy of the pinned sessions, newest pin first; see `DevicePins`. The pins themselves
 * are kept by each session's host (`shared/pins.ts`). Not stored on the session: writing its metadata
 * counts as activity, which would move it in every list sorted by recent use.
 * No `catch`: an unreadable list must not be replaced by an empty one on the next pin.
 * Still version 1: a host with an older plugin reads the same list and needs only `keys`.
 */
export const PINNED_SESSIONS = defineSettings({
  id: "pinned-sessions",
  scope: "device",
  version: 1,
  schema: z.object({
    keys: z.array(z.string()).default([]),
    at: z.record(z.string(), z.number()).default({}),
    synced: z.array(z.string()).default([]),
  }),
});

/** The pinboard's own filters and order, kept on each device. The search is not kept. */
export const PINBOARD_PREFERENCES = defineSettings({
  id: "pinboard-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    host: z.string().nullable().catch(null),
    kind: choice(["chat", "terminal"]),
    state: choice(["waiting", "error", "running", "finished", "open", "archived"]),
    project: z.string().nullable().catch(null),
    sort: z.enum(["pinned", "status", "recent", "name"]).catch("pinned"),
    cacheSort,
  }),
});

/** The timeline's last filters, kept on each device. The picked day and the search are not kept. */
export const TIMELINE_PREFERENCES = defineSettings({
  id: "timeline-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    host: z.string().nullable().catch(null),
    project: z.string().nullable().catch(null),
    provider: z.string().nullable().catch(null),
    state: choice(["attention", "open", "archived"]),
    session: choice(["main", "sub"]),
    showBackground: z.boolean().catch(false),
    period: choice(["today", "7d", "30d"]),
    cacheSort,
  }),
});

/** How the dashboard lists what to do and which sections are collapsed, kept on each device. */
export const DASHBOARD_PREFERENCES = defineSettings({
  id: "dashboard-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    order: z.enum(["priority", "project"]).catch("priority"),
    /** The same threads as cards or as a list. */
    layout: z.enum(["cards", "list"]).catch("cards"),
    folded: z.array(z.string()).catch(["stuck", "running", "unwritten"]),
    /** What is collapsed while only closed sessions show. */
    closedFolded: z.array(z.string()).catch([]),
    host: z.string().nullable().catch(null),
    project: z.string().nullable().catch(null),
    flags: z.array(z.enum(["unread", "important", "pinned", "uncommitted", "unpushed", "closed"])).catch([]),
  }),
});

/** The project cards' last filters and order, kept on each device. The host is the grid's own choice. */
export const PROJECTS_PREFERENCES = defineSettings({
  id: "projects-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    state: choice(["attention", "running", "open"]),
    period: choice(["today", "7d", "30d"]),
    sort: z.enum(["attention", "recent", "name", "sessions"]).catch("attention"),
  }),
});
