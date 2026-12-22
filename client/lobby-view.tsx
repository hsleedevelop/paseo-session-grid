import type { PluginTheme } from "@getpaseo/plugin";
import { useAgents, useWorkspaces, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { agentStatusFilter, isGridAgent, type AgentStatusFilter } from "./filters";
import { compareLobbySeats } from "./lobby-floor-model";
import { describeOfficeMood, type OfficeMoodAgent } from "./lobby-flavor";
import { LobbyProjectRoom } from "./lobby-room";
import { useHostOfficeStyles } from "./host-office-style";
import { OfficeMoodTicker, useLobbyNow } from "./office-mood-ticker";
import type { AgentLiveMap } from "./use-host-agents";
import { workspaceProject } from "./workspace-project";

interface LobbyViewProps {
  theme: PluginTheme;
  navigation: PluginScreenProps["navigation"];
  hostIds: readonly string[];
  hostLabel: (hostId: string) => string;
  showHostLabel: boolean;
  matchingAgents: readonly AgentRef[];
  searching: boolean;
  live: AgentLiveMap;
}

export function LobbyView({
  theme, navigation, hostIds, hostLabel, showHostLabel, matchingAgents, live, searching,
}: LobbyViewProps) {
  const { colors } = theme;
  const hostStyles = useHostOfficeStyles();
  const now = useLobbyNow();
  const [width, setWidth] = useState(0);
  const roomWidth = width > 0 ? Math.max(0, (width - 36) / 2) : undefined;
  const projectGroups = useWorkspaces({
    hosts: hostIds,
    groupBy: workspace => {
      const project = workspaceProject(workspace);
      return { key: "project/" + project.key, title: project.title };
    },
  });
  const { projectsByWorkspace, workspaceCounts } = useMemo(() => {
    const projectsByWorkspace = new Map<string, { key: string; title: string }>();
    const workspaceCounts = new Map<string, number>();
    for (const group of projectGroups) {
      workspaceCounts.set(group.key, group.items.length);
      for (const workspace of group.items) projectsByWorkspace.set(workspace.key, {
        key: group.key, title: group.title || "Untitled project",
      });
    }
    return { projectsByWorkspace, workspaceCounts };
  }, [projectGroups]);
  const rooms = useAgents({
    hosts: hostIds,
    where: isGridAgent,
    groupBy: agent => projectsByWorkspace.get(agent.workspace.key) ?? {
      key: "workspace/" + agent.workspace.key, title: "Workspace · " + agent.workspace.id,
    },
    orderBy: compareLobbySeats,
  });
  const statusGroups = useAgents({
    hosts: hostIds,
    where: isGridAgent,
    groupBy: agent => agentStatusFilter(agent, live),
  });
  const { mood, statuses } = useMemo(() => {
    const moodAgents: OfficeMoodAgent[] = [];
    const statusMap = new Map<string, AgentStatusFilter>();
    for (const group of statusGroups) {
      const status = group.key as AgentStatusFilter;
      for (const ref of group.items) {
        moodAgents.push({ ref, status });
        statusMap.set(ref.key, status);
      }
    }
    return { mood: describeOfficeMood(moodAgents, live, now), statuses: statusMap };
  }, [statusGroups, live, now]);
  const matching = useMemo(() => new Set(matchingAgents.map((agent) => agent.key)), [matchingAgents]);

  return (
    <View style={styles.body} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {rooms.length > 0 ? (
        <OfficeMoodTicker mood={mood} theme={theme} navigation={navigation} variant="bar" />
      ) : null}
      {rooms.length > 0 && !searching && matching.size === 0 ? (
        <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.foregroundMuted }]}>
          No agents match these filters.
        </Text>
      ) : null}
      <FlatList
        data={rooms}
        keyExtractor={(room) => room.key}
        numColumns={2}
        columnWrapperStyle={styles.roomRow}
        contentContainerStyle={styles.rooms}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text style={[styles.notice, { color: colors.foregroundMuted }]}>No open agents on the selected hosts.</Text>
        }
        renderItem={({ item }) => (
          <LobbyProjectRoom
            width={roomWidth}
            officeStyle={hostStyles.get(item.items[0].hostId) ?? "lab"}
            title={item.title ?? "Untitled project"}
            workspaceCount={workspaceCounts.get(item.key) ?? 1}
            theme={theme}
            agents={item.items}
            statuses={statuses}
            navigation={navigation}
            hostLabel={showHostLabel ? hostLabel(item.items[0].hostId) : null}
            matching={matching}
            live={live}
            now={now}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  rooms: { padding: 12, gap: 12 },
  roomRow: { gap: 12, alignItems: "flex-start" },
  notice: { padding: 12, textAlign: "center", fontSize: 12 },
});
