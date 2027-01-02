import type { z } from "zod";
import { GRID_PREFERENCES } from "../shared/preferences";
import { useDevicePreferences } from "./use-device-preferences";

export type GridPreferences = z.infer<typeof GRID_PREFERENCES.schema>;

const DEFAULTS: GridPreferences = {
  host: null,
  kind: null,
  session: null,
  status: null,
  showIdle: false,
  showClosed: false,
  provider: null,
  sort: "status",
  cacheSort: null,
  group: "none",
  density: "standard",
  timeline: false,
  projects: false,
  panorama: null,
  pinboard: false,
  dashboard: false,
  lobby: false,
  lobbyLayout: "rooms",
};

export type GridViewName = "grid" | "lobby" | "projects" | "panorama" | "timeline" | "pinboard" | "dashboard";

/** The choices that show one view and leave the others. A Panorama is of one `project`. */
export function showView(view: GridViewName, project: string | null = null): Pick<GridPreferences, "timeline" | "projects" | "panorama" | "pinboard" | "dashboard" | "lobby"> {
  return {
    timeline: view === "timeline",
    projects: view === "projects",
    panorama: view === "panorama" ? project : null,
    pinboard: view === "pinboard",
    dashboard: view === "dashboard",
    lobby: view === "lobby",
  };
}

/** Grid choices kept per device. */
export function useGridPreferences(): [GridPreferences, (patch: Partial<GridPreferences>) => void] {
  return useDevicePreferences(GRID_PREFERENCES, DEFAULTS);
}
