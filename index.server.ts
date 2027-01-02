import type { PluginServerContext } from "@getpaseo/plugin/server";
import { deleteIdleAgent } from "./server/delete-agent";
import { registerCacheTimes } from "./server/cache-times";
import { registerNotes } from "./server/note-store";
import { registerPanorama } from "./server/panorama";
import { registerPins } from "./server/pin-store";
import { registerReplyWaits } from "./server/reply-waits";
import { registerStats } from "./server/stats-store";
import { deleteAgentRpc } from "./shared/agent-actions";

export default function contribute(server: PluginServerContext) {
  server.handle(deleteAgentRpc, deleteIdleAgent);
  registerCacheTimes(server);
  registerNotes(server);
  registerPanorama(server);
  registerPins(server);
  registerReplyWaits(server);
  return registerStats(server);
}
