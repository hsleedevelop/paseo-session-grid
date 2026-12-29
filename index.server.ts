import type { PluginServerContext } from "@getpaseo/plugin/server";
import { deleteIdleAgent } from "./server/delete-agent";
import { registerCacheTimes } from "./server/cache-times";
import { registerNotes } from "./server/note-store";
import { registerPins } from "./server/pin-store";
import { registerStats } from "./server/stats-store";
import { deleteAgentRpc } from "./shared/agent-actions";

export default function contribute(server: PluginServerContext) {
  server.handle(deleteAgentRpc, deleteIdleAgent);
  registerCacheTimes(server);
  registerNotes(server);
  registerPins(server);
  return registerStats(server);
}
