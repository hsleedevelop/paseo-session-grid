import { useAgents, useHosts, useTerminals, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { agentStatusFilter, isGridAgent, STATUS_LABEL, type AgentStatusFilter } from "./filters";
import { statusColor } from "./palette";
import { usePinAction } from "./pin-action";
import { usePinStore, usePinSync } from "./pins";
import { StatusRing } from "./tile";
import { useAppActive } from "./use-app-active";
import { useScreenStates } from "./terminal-screen-state";
import { useHostAgents } from "./use-host-agents";
import { terminalHookStatus, useTerminalAttention } from "./use-terminal-attention";

const SHOWN: readonly AgentStatusFilter[] = ["waiting", "running", "finished"];

export function GridSidebarItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  usePinAction(usePinStore());
  usePinSync();
  const hosts = useHosts();
  const appActive = useAppActive();
  const onlineHostIds = useMemo(() => hosts.filter((h) => h.status === "online").map((h) => h.serverId), [hosts]);
  const live = useHostAgents(onlineHostIds, appActive);
  // Terminal attention arrives only as events; listening here keeps them while the grid is closed.
  const terminalAttention = useTerminalAttention(onlineHostIds);
  const screenStates = useScreenStates();
  const groups = useAgents({ where: isGridAgent, groupBy: (agent) => agentStatusFilter(agent, live) });
  const terminalGroups = useTerminals({
    hosts: onlineHostIds,
    groupBy: (terminal) =>
      terminalHookStatus(terminalAttention, terminal.hostId, terminal.ref.id) ?? screenStates.get(terminal.ref.key) ?? "none",
  });
  // Chats plus terminals with a status (hook signal, else the grid card's last screen reading).
  const counts = new Map(groups.map((group) => [group.key, group.items.length]));
  for (const group of terminalGroups) {
    if (group.key !== "none") counts.set(group.key, (counts.get(group.key) ?? 0) + group.items.length);
  }

  // Background sessions have no card, but one waiting for an approval still needs an answer.
  const hidden = [...live.values()].filter((agent) => agent.background && agent.pending.length > 0).length;
  if (hidden > 0) counts.set("waiting", (counts.get("waiting") ?? 0) + hidden);
  const badges = SHOWN.filter((status) => (counts.get(status) ?? 0) > 0);
  const trailing =
    badges.length > 0 ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {badges.map((status) => {
          const color = statusColor(theme, status);
          const count = counts.get(status) ?? 0;
          return (
            <Pressable
              key={status}
              accessibilityRole="button"
              accessibilityLabel={`${count} ${STATUS_LABEL[status]}, show in grid`}
              // `at` changes on every press, so pressing the same count again re-applies the filter.
              onPress={() => openScreen({ screenId: "grid", params: { status, at: String(Date.now()) } })}
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              {status === "finished" ? (
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
              ) : (
                <StatusRing
                  color={color}
                  filled={status === "running"}
                  motion={status === "running" ? "spin" : status === "waiting" ? "pulse" : null}
                />
              )}
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{count}</Text>
            </Pressable>
          );
        })}
      </View>
    ) : undefined;

  return (
    <SidebarRow
      icon="LayoutGrid"
      active={currentScreen?.screenId === "grid"}
      onPress={() => openScreen({ screenId: "grid" })}
      trailing={trailing}
    />
  );
}
