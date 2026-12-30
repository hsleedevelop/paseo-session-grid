import { defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** One host's sessions whose last reply needs an answer, sent again whenever one changes. */
export const replyWaitsSubscription = defineSubscription({
  name: "reply-waits.watch",
  input: z.object({}),
  /** `at` is when the reply was written, on the host's clock. */
  event: z.object({ waits: z.array(z.object({ id: z.string(), at: z.string() })) }),
});
