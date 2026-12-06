import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, useAgents, useWorkspace, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList } from "@getpaseo/plugin/client/ui";
import { memo, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { isGridAgent } from "./filters";
import { compareLobbySeats } from "./lobby-floor-model";
import { LobbySeat } from "./lobby-seat";
import { withAlpha } from "./palette";
import type { AgentLiveMap } from "./use-host-agents";

interface LobbyViewProps {
  theme: PluginTheme;
  compact: boolean;
  navigation: PluginScreenProps["navigation"];
  hostIds: readonly string[];
  hostLabel: (hostId: string) => string;
  showHostLabel: boolean;
  matchingAgents: readonly AgentRef[];
  searching: boolean;
  live: AgentLiveMap;
}

export function LobbyView({
  theme, compact, navigation, hostIds, hostLabel, showHostLabel, matchingAgents, live, searching,
}: LobbyViewProps) {
  const { colors } = theme;
  const [width, setWidth] = useState(0);
  const columns = compact || width < 720 ? 1 : width < 1130 ? 2 : 3;
  const rooms = useAgents({
    hosts: hostIds,
    where: isGridAgent,
    groupBy: (agent) => agent.workspace.key,
    orderBy: compareLobbySeats,
  });
  const matching = useMemo(() => new Set(matchingAgents.map((agent) => agent.key)), [matchingAgents]);

  return (
    <View style={styles.body} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {rooms.length > 0 && !searching && matching.size === 0 ? (
        <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.foregroundMuted }]}>
          No agents match these filters.
        </Text>
      ) : null}
      <FlatList
        key={columns}
        data={rooms}
        keyExtractor={(room) => room.key}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? styles.roomRow : undefined}
        contentContainerStyle={styles.rooms}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={[styles.notice, { color: colors.foregroundMuted }]}>No open agents on the selected hosts.</Text>
        }
        renderItem={({ item }) => (
          <LobbyRoom
            theme={theme}
            agents={item.items}
            navigation={navigation}
            hostLabel={showHostLabel ? hostLabel(item.items[0].hostId) : null}
            matching={matching}
            live={live}
          />
        )}
      />
    </View>
  );
}

const LobbyRoom = memo(function LobbyRoom({
  theme, agents, hostLabel, navigation, matching, live,
}: {
  theme: PluginTheme;
  agents: readonly AgentRef[];
  hostLabel: string | null;
  navigation: PluginScreenProps["navigation"];
  matching: ReadonlySet<string>;
  live: AgentLiveMap;
}) {
  const { colors } = theme;
  const workspaceRef = useAgent(agents[0], (agent) => agent.workspace);
  const workspace = useWorkspace(workspaceRef ?? "", (item) => ({
    name: item.title ?? item.name,
    project: item.projectDisplayName,
    branch: item.branch,
  }));
  const name = workspace?.name ?? workspaceRef?.id ?? "Workspace";
  const subtitle = [...new Set([workspace?.project, workspace?.branch, hostLabel])].filter((part) => part && part !== name).join(" · ");

  return (
    <View style={[styles.room, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>
      <View style={[styles.roomHeader, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <View style={styles.roomTitle}>
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.heading, { color: colors.foreground }]}>{name}</Text>
          {subtitle ? (
            <Text numberOfLines={1} style={[styles.subtitle, { color: colors.foregroundMuted }]}>{subtitle}</Text>
          ) : null}
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
          {agents.length} {agents.length === 1 ? "agent" : "agents"}
        </Text>
      </View>
      <View style={[styles.floor, { backgroundColor: withAlpha(colors.accent, 0.05), borderColor: colors.border }]}>
        {agents.map((agent) => (
          <LobbySeat
            key={agent.key}
            agent={agent}
            place="room"
            theme={theme}
            navigation={navigation}
            dimmed={!matching.has(agent.key)}
            live={live}
          />
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  body: { flex: 1 },
  rooms: { padding: 12, gap: 12 },
  roomRow: { gap: 12 },
  room: { flex: 1, borderWidth: 1, borderRadius: 8, overflow: "hidden" },
  roomHeader: {
    minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    gap: 12, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1,
  },
  roomTitle: { flex: 1, minWidth: 0 },
  heading: { fontSize: 13, fontWeight: "700" },
  subtitle: { fontSize: 11, marginTop: 2 },
  floor: {
    flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start",
    minHeight: 130, padding: 8, gap: 4, borderTopWidth: 3,
  },
  notice: { padding: 12, textAlign: "center", fontSize: 12 },
});
