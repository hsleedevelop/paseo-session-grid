import type { PluginTheme } from "@getpaseo/plugin";
import { useAgents, useWorkspaces, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AgentLab, type LabAgent } from "./agent-lab";
import { Chip } from "./chip";
import { agentStatusFilter, isGridAgent, type AgentStatusFilter } from "./filters";
import { compareLobbySeats } from "./lobby-floor-model";
import { describeOfficeMood } from "./lobby-flavor";
import { officeStyles, useHostOfficeStyles } from "./host-office-style";
import { OfficeMoodTicker, useLobbyNow } from "./office-mood-ticker";
import { statusColor } from "./palette";
import type { AgentLiveMap } from "./use-host-agents";

interface LobbyFloorViewProps {
  theme: PluginTheme;
  navigation: PluginScreenProps["navigation"];
  hostIds: readonly string[];
  hostLabel: (hostId: string) => string;
  matchingAgents: readonly AgentRef[];
  live: AgentLiveMap;
  searching: boolean;
}

interface Floor {
  hostId: string;
  agents: LabAgent[];
}

const ALL_AGENTS = "lab/all";
const UNASSIGNED = "lab/unassigned";
const PROJECT_PREFIX = "lab/project/";

export function LobbyFloorView({ theme, navigation, hostIds, hostLabel, matchingAgents, live, searching }: LobbyFloorViewProps) {
  const { colors } = theme;
  const hostStyles = useHostOfficeStyles();
  const now = useLobbyNow();
  const [project, setProject] = useState<string | null>(null);
  const projectGroups = useWorkspaces({
    hosts: hostIds,
    groupBy: workspace => ({ key: workspace.project.key, title: workspace.projectDisplayName }),
  });
  const projectsByWorkspace = useMemo(() => {
    const result = new Map<string, { key: string; title: string }>();
    for (const group of projectGroups) {
      const metadata = { key: PROJECT_PREFIX + group.key, title: group.title || "Unassigned project" };
      for (const ref of group.items) result.set(ref.key, metadata);
    }
    return result;
  }, [projectGroups]);
  const agentGroups = useAgents({
    hosts: hostIds,
    where: agent => isGridAgent(agent),
    orderBy: compareLobbySeats,
    groupBy: agent => [ALL_AGENTS, agentStatusFilter(agent, live),
      projectsByWorkspace.get(agent.workspace.key) ?? { key: UNASSIGNED, title: "Unassigned project" }],
  });
  const matching = useMemo(() => new Set(matchingAgents.map(agent => agent.key)), [matchingAgents]);
  const { floors, projects, total } = useMemo(() => {
    const statuses = new Map<string, AgentStatusFilter>();
    const projectsByAgent = new Map<string, string>();
    const counts: { key: string; title: string; count: number }[] = [];
    for (const group of agentGroups) {
      if (group.key === ALL_AGENTS) continue;
      if (group.key === UNASSIGNED || group.key.startsWith(PROJECT_PREFIX)) {
        counts.push({ key: group.key, title: group.title || "Unassigned project", count: group.items.length });
        for (const ref of group.items) projectsByAgent.set(ref.key, group.key);
      } else {
        for (const ref of group.items) statuses.set(ref.key, group.key as AgentStatusFilter);
      }
    }
    const byHost = new Map(hostIds.map(hostId => [hostId, { hostId, agents: [] } as Floor]));
    const all = agentGroups.find(group => group.key === ALL_AGENTS)?.items ?? [];
    for (const ref of all) {
      const floor = byHost.get(ref.hostId);
      const status = statuses.get(ref.key);
      if (!floor || !status) continue;
      floor.agents.push({ ref, project: projectsByAgent.get(ref.key) ?? UNASSIGNED, status });
    }
    return {
      floors: [...byHost.values()],
      projects: counts.sort((a, b) => a.title.localeCompare(b.title) || a.key.localeCompare(b.key)),
      total: all.length,
    };
  }, [agentGroups, hostIds]);

  const selected = projects.some(item => item.key === project) ? project : null;
  const projectLabels = useMemo(() => {
    const repeated = new Set<string>();
    const seen = new Set<string>();
    for (const item of projects) {
      if (seen.has(item.title)) repeated.add(item.title);
      seen.add(item.title);
    }
    const labels = new Map<string, string>();
    for (const item of projects) {
      const host = repeated.has(item.title) && floors.find(floor => floor.agents.some(agent => agent.project === item.key));
      labels.set(item.key, host ? `${item.title} (${hostLabel(host.hostId)})` : item.title);
    }
    return labels;
  }, [floors, hostLabel, projects]);
  const shownFloors = useMemo(() => selected === null ? floors : floors.filter(floor =>
    floor.agents.some(agent => agent.project === selected),
  ), [floors, selected]);
  const hasMatch = shownFloors.some(floor => floor.agents.some(agent =>
    (selected === null || agent.project === selected) && matching.has(agent.ref.key),
  ));

  const renderFloor = useCallback(({ item }: { item: Floor }) => {
    const officeStyle = hostStyles.get(item.hostId) ?? "lab";
    const agents = selected === null ? item.agents : item.agents.filter(agent => agent.project === selected);
    const waiting = agents.filter(agent => agent.status === "waiting").length;
    const errors = agents.filter(agent => agent.status === "error").length;
    const mood = describeOfficeMood(agents, live, now);
    return (
      <View style={styles.floor}>
        <View style={[styles.floorHeader, { backgroundColor: colors.surface2, borderColor: officeStyles[officeStyle].accent }]}>
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.hostName, { color: colors.foreground }]}>{hostLabel(item.hostId)}</Text>
          <OfficeMoodTicker mood={mood} theme={theme} navigation={navigation} variant="inline" />
          <View style={styles.counts}>
            <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{agents.length} {agents.length === 1 ? "agent" : "agents"}</Text>
            {waiting > 0 ? <Text style={[styles.signal, { color: statusColor(theme, "waiting") }]}>{waiting} waiting</Text> : null}
            {errors > 0 ? <Text style={[styles.signal, { color: statusColor(theme, "error") }]}>{errors} {errors === 1 ? "error" : "errors"}</Text> : null}
          </View>
        </View>
        <AgentLab agents={item.agents} project={selected} matching={matching} live={live} now={now} theme={theme} navigation={navigation} officeStyle={officeStyle} />
      </View>
    );
  }, [colors, hostLabel, hostStyles, live, matching, navigation, now, selected, theme]);

  if (floors.length === 0) {
    return <Text style={[styles.notice, { color: colors.foregroundMuted }]}>No open agents on the selected hosts.</Text>;
  }

  return (
    <View style={styles.body}>
      {projects.length > 0 ? (
        <View style={styles.projectBar}>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>Projects</Text>
          <Chip theme={theme} label="All projects" count={total} selected={selected === null} onPress={() => setProject(null)} />
          {projects.map(item => <Chip key={item.key} theme={theme} label={projectLabels.get(item.key) ?? item.title} count={item.count}
            selected={selected === item.key} onPress={() => setProject(item.key)} />)}
        </View>
      ) : null}
      {total > 0 && !searching && !hasMatch ? (
        <Text accessibilityLiveRegion="polite" style={[styles.notice, { color: colors.foregroundMuted }]}>
          No agents match these filters.
        </Text>
      ) : null}
      <FlatList data={shownFloors} keyExtractor={floor => floor.hostId} renderItem={renderFloor}
        contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
        initialNumToRender={2} maxToRenderPerBatch={2} windowSize={5} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1 },
  list: { paddingHorizontal: 12, paddingBottom: 16 },
  projectBar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingTop: 8 },
  floor: { width: "100%", maxWidth: 1550, alignSelf: "center", marginTop: 10 },
  notice: { padding: 12, textAlign: "center", fontSize: 12 },
  floorHeader: {
    flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8,
    minHeight: 36, paddingHorizontal: 12, paddingVertical: 6, borderLeftWidth: 4, borderTopRightRadius: 6,
  },
  hostName: { flexGrow: 1, flexShrink: 1, minWidth: 80, fontSize: 14, fontWeight: "700" },
  counts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", maxWidth: "66%", gap: 8 },
  signal: { fontSize: 11, fontWeight: "700" },
});
