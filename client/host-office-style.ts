import { useHosts } from "@getpaseo/plugin/client";
import { useMemo } from "react";

export const officeStyles = {
  lab: { backdrop: "#141b2b", sign: "#244556", accent: "#609e9f" },
  retro: { backdrop: "#141c29", sign: "#493744", accent: "#ba8297" },
  hotel: { backdrop: "#29242a", sign: "#60442e", accent: "#c89853" },
} as const;
export type OfficeStyleId = keyof typeof officeStyles;
const styleIds: readonly OfficeStyleId[] = ["lab", "retro", "hotel"];

export function hostOfficeStyles(hostIds: readonly string[]): ReadonlyMap<string, OfficeStyleId> {
  const result = new Map<string, OfficeStyleId>();
  const usage = styleIds.map(() => 0);
  for (const hostId of [...new Set(hostIds)].sort()) {
    let hash = 2166136261;
    for (let index = 0; index < hostId.length; index++) hash = Math.imul(hash ^ hostId.charCodeAt(index), 16777619);
    const start = (hash >>> 0) % styleIds.length;
    const minimum = Math.min(...usage);
    let slot = start;
    while (usage[slot] > minimum) slot = (slot + 1) % styleIds.length;
    usage[slot]++;
    result.set(hostId, styleIds[slot]);
  }
  return result;
}

export function useHostOfficeStyles() {
  // All saved hosts, including offline hosts, keep filtering from changing the palette assignment.
  const hosts = useHosts();
  return useMemo(() => hostOfficeStyles(hosts.map(host => host.serverId)), [hosts]);
}
