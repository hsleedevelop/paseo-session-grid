import { useHosts, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { shared } from "./shared-state";
import { currentLive, refreshHosts } from "./use-host-agents";
import { nextInQueue, waitingQueue } from "./waiting-queue";

/**
 * Opens the next waiting session on any online host. A shortcut's callback can neither list hosts
 * nor open an agent, but a screen can do both, so the shortcut passes through here.
 */
export function NextWaitingScreen({ theme, params, navigation, openScreen }: PluginScreenProps) {
  const { colors } = theme;
  const hosts = useHosts();
  const latest = useRef({ hosts, navigation });
  latest.current = { hosts, navigation };
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setMessage(null);
    void (async () => {
      const online = latest.current.hosts.filter((host) => host.status === "online");
      const hostIds = online.map((host) => host.serverId);
      const failed = await refreshHosts(hostIds);
      if (cancelled) return;
      const next = nextInQueue(waitingQueue(currentLive(hostIds)), shared.cursor);
      const { navigation: nav } = latest.current;
      if (next && nav) {
        shared.cursor = next;
        const slash = next.key.indexOf("/");
        nav.openAgent({ serverId: next.key.slice(0, slash), agentId: next.key.slice(slash + 1) });
        return;
      }
      const unread = online.filter((host) => failed.includes(host.serverId)).map((host) => host.label);
      setMessage(`No session is waiting for you.${unread.length ? ` Could not check ${unread.join(", ")}.` : ""}`);
    })();
    return () => {
      cancelled = true;
    };
  }, [params.at]);

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: colors.surface0 }}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted, textAlign: "center" }}>
        {message ?? "Opening the next waiting session…"}
      </Text>
      {message ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => openScreen({ screenId: "grid", params: { view: "grid", at: String(Date.now()) } })}
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
        >
          <Text style={{ color: colors.foreground }}>Open session grid</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
