import type { SettingsDefinition } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";

const SAVE_DELAY_MS = 500;

/**
 * Screen choices kept per device. The screen works from local state right away; stored values replace
 * the defaults once they load, and changes are saved after a short pause. When storage is
 * unavailable the screen keeps working with in-memory choices.
 */
export function useDevicePreferences<Shape extends z.ZodRawShape>(
  definition: SettingsDefinition<z.ZodObject<Shape>>,
  defaults: z.infer<z.ZodObject<Shape>>,
): [z.infer<z.ZodObject<Shape>>, (patch: Partial<z.infer<z.ZodObject<Shape>>>) => void] {
  type Values = z.infer<z.ZodObject<Shape>>;
  const settings = useSettings(definition);
  const [values, setValues] = useState<Values>(defaults);
  const loaded = useRef(false);
  const latest = useRef(settings);
  latest.current = settings;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Values | null>(null);
  /** Choices made before the stored values arrived, which must win over them. */
  const early = useRef<Partial<Values>>({});

  useEffect(() => {
    if (loaded.current || settings.status !== "ready") return;
    loaded.current = true;
    const next = { ...defaults, ...settings.values, ...early.current };
    if (pending.current) pending.current = next;
    setValues(next);
    // `defaults` is a constant of the calling screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const update = useCallback((patch: Partial<Values>) => {
    if (!loaded.current) early.current = { ...early.current, ...patch };
    setValues((current) => {
      const next = { ...current, ...patch };
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pending.current = next;
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null;
        const state = latest.current;
        if (state.status !== "ready" || !pending.current) return;
        void state.save(pending.current, state.revision);
        pending.current = null;
      }, SAVE_DELAY_MS);
      return next;
    });
  }, []);

  return [values, update];
}
