import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const choice = <T extends string>(values: readonly [T, ...T[]]) => z.enum(values).nullable().catch(null);

/** The grid's last filter, sort, grouping, density and view (grid, lobby, projects or timeline) choices, kept on each device. */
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
    group: z.enum(["none", "project", "host"]).catch("none"),
    density: z.enum(["simple", "standard", "detailed"]).catch("standard"),
    /** The session timeline, shown in place of the grid or lobby. */
    timeline: z.boolean().catch(false),
    /** The project cards, shown in place of the grid or lobby. */
    projects: z.boolean().catch(false),
    lobby: z.boolean().catch(false),
    lobbyLayout: z.enum(["rooms", "floors"]).catch("rooms"),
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
