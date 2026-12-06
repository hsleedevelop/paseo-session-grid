import { useSettings } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { GRID_PREFERENCES } from "../shared/preferences";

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
  group: "none",
  density: "standard",
  lobby: false,
  lobbyLayout: "rooms",
};
const SAVE_DELAY_MS = 500;

/**
 * Grid choices kept per device. The grid works from local state right away; stored values replace
 * the defaults once they load, and changes are saved after a short pause. When storage is
 * unavailable the grid keeps working with in-memory choices.
 */
export function useGridPreferences(): [GridPreferences, (patch: Partial<GridPreferences>) => void] {
  const settings = useSettings(GRID_PREFERENCES);
  const [values, setValues] = useState<GridPreferences>(DEFAULTS);
  const loaded = useRef(false);
  const latest = useRef(settings);
  latest.current = settings;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<GridPreferences | null>(null);

  useEffect(() => {
    if (loaded.current || settings.status !== "ready") return;
    loaded.current = true;
    setValues({ ...DEFAULTS, ...settings.values });
  }, [settings]);

  // Leaving the screen right after a change (opening a workspace) still saves it.
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const state = latest.current;
      if (pending.current && state.status === "ready") void state.save(pending.current, state.revision);
    },
    [],
  );

  const update = useCallback((patch: Partial<GridPreferences>) => {
    setValues((current) => {
      const next = { ...current, ...patch };
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pending.current = next;
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null;
        pending.current = null;
        const state = latest.current;
        if (state.status === "ready") void state.save(next, state.revision);
      }, SAVE_DELAY_MS);
      return next;
    });
  }, []);

  return [values, update];
}
