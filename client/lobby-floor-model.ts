import type { PluginAgentSnapshot } from "@getpaseo/plugin";

export function compareLobbySeats(a: PluginAgentSnapshot, b: PluginAgentSnapshot): number {
  return a.createdAt.localeCompare(b.createdAt) || a.ref.key.localeCompare(b.ref.key);
}
