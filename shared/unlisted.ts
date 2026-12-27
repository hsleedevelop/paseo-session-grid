import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * Stored sessions of the plugin's own host that Paseo's session list leaves out because their
 * project was removed. They have the fields a timeline row is made of.
 */
export const unlistedSessionsRpc = defineRpc({
  name: "sessions.unlisted",
  input: z.object({}),
  output: z.object({
    sessions: z.array(
      z.object({
        agent: z.object({
          id: z.string(),
          title: z.string().nullable(),
          provider: z.string(),
          model: z.string().nullable(),
          cwd: z.string(),
          workspaceId: z.string().nullable(),
          status: z.string(),
          labels: z.record(z.string(), z.string()),
          createdAt: z.string(),
          lastUserMessageAt: z.string().nullable(),
          archivedAt: z.string().nullable(),
          background: z.boolean(),
        }),
        project: z.object({ projectName: z.string(), workspaceName: z.string().nullable() }),
      }),
    ),
  }),
});
