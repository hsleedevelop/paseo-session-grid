import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** A pinned session of the plugin's own host. `id` is its pin key without the host. */
const pin = z.object({
  id: z.string().min(1).max(200),
  /** When it was pinned. Zero or less for a pin from before times were kept: only its place in the list is known. */
  at: z.number(),
});

/** One host's pins, sent again whenever one changes. */
export const pinsSubscription = defineSubscription({
  name: "pins.watch",
  input: z.object({}),
  event: z.object({ pins: z.array(pin) }),
});

export const setPinRpc = defineRpc({
  name: "pins.set",
  input: z.object({ id: pin.shape.id, pinned: z.boolean() }),
  output: z.object({}),
});

/** Adds the pins a device kept before hosts did. A pin the host already has stays as it is. */
export const importPinsRpc = defineRpc({
  name: "pins.import",
  input: z.object({ pins: z.array(pin) }),
  output: z.object({}),
});
