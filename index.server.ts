import type { PluginServerContext } from "@getpaseo/plugin/server";
import { deleteIdleAgent } from "./server/delete-agent";
import { registerCacheTimes } from "./server/cache-times";
import { registerStats } from "./server/stats-store";
import { deleteAgentRpc } from "./shared/agent-actions";

export default function contribute(server: PluginServerContext) {
  server.handle(deleteAgentRpc, deleteIdleAgent);
  registerCacheTimes(server);
  return registerStats(server);
}
