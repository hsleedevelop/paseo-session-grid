import type { RpcInput } from "@getpaseo/plugin";
import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import { homedir } from "node:os";
import { join } from "node:path";
import type { deleteAgentRpc } from "../shared/agent-actions";

type Paseo = Parameters<Parameters<PluginServerContext["handle"]>[1]>[1] extends { paseo: infer P } ? P : never;

/** The plugin process may not inherit the login shell's PATH; try the usual install spots. */
const CLI_CANDIDATES = [process.env.PASEO_HOOK_CLI, "paseo", join(homedir(), ".local", "bin", "paseo")].filter(
  (candidate): candidate is string => Boolean(candidate),
);

export async function deleteIdleAgent(
  { agentId }: RpcInput<typeof deleteAgentRpc>,
  { paseo }: { paseo: Paseo },
): Promise<{ ok: boolean; error: string | null }> {
  // Re-check on the server: the card may be stale, and delete interrupts a running agent.
  const snapshot = await paseo.agents.ref(agentId).refresh();
  if (!snapshot) return { ok: false, error: "Agent not found." };
  if (snapshot.agent.status !== "idle") return { ok: false, error: `Agent is ${snapshot.agent.status}, not idle.` };

  let lastError = "Paseo CLI not found.";
  for (const cli of CLI_CANDIDATES) {
    try {
      // A full UUID, never a prefix, so the CLI cannot match another agent.
      await execCommand(cli, ["agent", "delete", agentId, "--json"], { timeout: 30_000 });
      return { ok: true, error: null };
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      lastError = error instanceof Error ? error.message : String(error);
      if (code !== "ENOENT") break; // the CLI ran and failed; trying another path would not help
    }
  }
  console.error(`[grid-view] delete ${agentId} failed: ${lastError}`);
  return { ok: false, error: lastError };
}
