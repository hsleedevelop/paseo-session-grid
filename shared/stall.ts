import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const STALL_CHOICES = [0, 5, 10, 20, 30] as const;
export const DEFAULT_STALL_MINUTES = 10;

/** Minutes without output before a running card is marked; 0 turns the mark off. Kept on each device. */
export const STALL_SETTINGS = defineSettings({
  id: "stall",
  scope: "device",
  version: 1,
  schema: z.object({
    minutes: z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(20), z.literal(30)]).catch(DEFAULT_STALL_MINUTES),
  }),
});
