import type { PluginServerContext } from "@getpaseo/plugin/server";
import { deleteIdleAgent } from "./server/delete-agent";
import { registerStats } from "./server/stats-store";
import { deleteAgentRpc } from "./shared/agent-actions";

export default function contribute(server: PluginServerContext) {
  server.handle(deleteAgentRpc, deleteIdleAgent);
  return registerStats(server);
}
