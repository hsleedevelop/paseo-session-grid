import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Hard-deletes an idle agent on the plugin's own host. The SDK has no delete, so the server runs the CLI. */
export const deleteAgentRpc = defineRpc({
  name: "agent.delete",
  input: z.object({ agentId: z.string().uuid() }),
  output: z.object({ ok: z.boolean(), error: z.string().nullable() }),
});
