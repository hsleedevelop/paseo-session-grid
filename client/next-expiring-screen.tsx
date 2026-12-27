import { useAgents, useHosts, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { nextExpiring } from "./cache-model";
import { agentStatusFilter } from "./filters";
import { JumpMessage } from "./jump-message";
import { shared } from "./shared-state";
import { useCacheTimes } from "./use-cache-times";
import { liveKey, useHostAgents } from "./use-host-agents";

export const NEXT_EXPIRING_SCREEN = "next-expiring";

/** `at` changes on every call, so asking again while the screen is open moves on. */
export const nextExpiringScreen = () => ({ screenId: NEXT_EXPIRING_SCREEN, params: { at: String(Date.now()) } });

/** A host that does not answer must not hold up the others. */
const WAIT_MS = 4_000;

/**
 * Opens the session whose prompt cache expires next, on any online host. A screen for the same
 * reason as NextWaitingScreen. Running sessions renew their own cache, and a subagent's session is
 * its parent's to continue, so neither is in line.
 */
export function NextExpiringScreen({ theme, params, navigation, openScreen }: PluginScreenProps) {
  const hostIds = useHosts().filter((host) => host.status === "online").map((host) => host.serverId);
  const live = useHostAgents(hostIds, true);
  const caches = useCacheTimes(true);
  const agents = useAgents({
    hosts: hostIds,
    where: (agent) => !agent.background && agent.parentAgentId === null && agentStatusFilter(agent, live) !== "running",
  });
  const [late, setLate] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const handled = useRef<string | null>(null);
  const at = params.at ?? "";

  useEffect(() => {
    setMessage(null);
    const timer = setTimeout(() => setLate(at), WAIT_MS);
    return () => clearTimeout(timer);
  }, [at]);

  const ready = caches.ready || late === at;
  useEffect(() => {
    if (!ready || !navigation || handled.current === at) return;
    handled.current = at;
    const sessions = agents.flatMap((ref) => {
      const cache = caches.live.get(ref.id);
      return cache ? [{ key: liveKey(ref.hostId, ref.id), expiresAt: cache.expiresAt, ref }] : [];
    });
    const next = nextExpiring(sessions, shared.expiringCursor);
    if (!next) {
      setMessage(caches.available ? "No idle session has a live prompt cache." : "No connected host reports prompt cache times.");
      return;
    }
    shared.expiringCursor = { key: next.key, expiresAt: next.expiresAt };
    const { ref } = sessions.find(({ key }) => key === next.key)!;
    navigation.openAgent({ serverId: ref.hostId, agentId: ref.id });
    // Runs once per request, with what is known when the hosts have answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, at, navigation]);

  return <JumpMessage theme={theme} openScreen={openScreen} message={message} pending="Opening the session whose cache expires next…" />;
}
