import type { PluginAgentSnapshot, PluginTerminalSnapshot } from "@getpaseo/plugin";
import {
  useAgents,
  useHosts,
  useTerminals,
  useWorkspaces,
  type AgentRef,
  type PluginScreenProps,
  type TerminalRef,
} from "@getpaseo/plugin/client";
import { FlatList, ProviderIcon, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View, type ViewToken } from "react-native";
import { AgentTile } from "./agent-tile";
import { Chip } from "./chip";
import {
  agentStatusFilter,
  compareAgents,
  DENSITIES,
  DENSITY_LABEL,
  isGridAgent,
  isSubSession,
  KIND_LABEL,
  matchesQuery,
  SESSION_LABEL,
  SORT_KEYS,
  SORT_LABEL,
  STATUS_FILTERS,
  STATUS_LABEL,
  STATUS_RANK,
  NO_STATUS_RANK,
  statusVisible,
  type AgentStatusFilter,
  type RadioStatus,
} from "./filters";
import { statusColor } from "./palette";
import { TerminalTile } from "./terminal-tile";
import { TILE_MIN_WIDTH } from "./tile";
import { useAppActive } from "./use-app-active";
import { useConversationSearch } from "./use-conversation-search";
import { useGridPreferences, type GridPreferences } from "./use-grid-preferences";
import { useScreenStates } from "./terminal-screen-state";
import { useHostAgents } from "./use-host-agents";
import { terminalHookStatus, useTerminalAttention } from "./use-terminal-attention";

type GridItem = { kind: "agent"; ref: AgentRef } | { kind: "terminal"; ref: TerminalRef };
type GridRow =
  | { type: "header"; key: string; title: string; count: number }
  | { type: "tiles"; key: string; items: GridItem[] };

const GROUP_LABEL: Record<GridPreferences["group"], string> = { none: "None", project: "Project", host: "Host" };
const GROUPS: readonly GridPreferences["group"][] = ["none", "project", "host"];

function countByHost(refs: readonly { hostId: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const ref of refs) counts.set(ref.hostId, (counts.get(ref.hostId) ?? 0) + 1);
  return counts;
}

/** Wall clock for elapsed times; ticks only when a tile shows them. */
function useNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

/** Splits items into rows of `columns` tiles, with a header row before each group when grouping. */
function buildRows(
  items: readonly GridItem[],
  columns: number,
  groupOf: ((item: GridItem) => { key: string; title: string }) | null,
): GridRow[] {
  const groups = new Map<string, { title: string; items: GridItem[] }>();
  for (const item of items) {
    const group = groupOf ? groupOf(item) : { key: "all", title: "" };
    const bucket = groups.get(group.key) ?? { title: group.title, items: [] };
    bucket.items.push(item);
    groups.set(group.key, bucket);
  }
  const rows: GridRow[] = [];
  for (const [key, group] of groups) {
    if (groupOf) rows.push({ type: "header", key: `h:${key}`, title: group.title, count: group.items.length });
    for (let index = 0; index < group.items.length; index += columns) {
      rows.push({ type: "tiles", key: `r:${key}:${index}`, items: group.items.slice(index, index + columns) });
    }
  }
  return rows;
}

export function GridScreen({ theme, layout, navigation, params, host }: PluginScreenProps) {
  const { colors } = theme;
  const hosts = useHosts();
  const [prefs, setPrefs] = useGridPreferences();
  const { kind, session, status: selectedStatus, showIdle, provider, sort, group, density } = prefs;
  const [query, setQuery] = useState("");
  const [width, setWidth] = useState(0);
  const [visibleKeys, setVisibleKeys] = useState<ReadonlySet<string>>(() => new Set());
  const appActive = useAppActive();
  const now = useNow(density !== "simple" && appActive);

  // The sidebar's status counts open the grid with `status` and a fresh `at`; apply each press.
  const statusParam = params.status;
  const pressedAt = params.at;
  useEffect(() => {
    if (statusParam && (STATUS_FILTERS as readonly string[]).includes(statusParam)) {
      setPrefs({ status: statusParam as RadioStatus, kind: null, session: null, provider: null });
    }
  }, [statusParam, pressedAt, setPrefs]);

  const onlineHostIds = useMemo(() => hosts.filter((h) => h.status === "online").map((h) => h.serverId), [hosts]);
  // A saved host that is offline or gone falls back to all hosts.
  const selectedHost = prefs.host !== null && onlineHostIds.includes(prefs.host) ? prefs.host : null;
  const queryHosts = useMemo(
    () => (selectedHost === null ? onlineHostIds : [selectedHost]),
    [selectedHost, onlineHostIds],
  );
  const live = useHostAgents(queryHosts, appActive);
  const hostLabel = (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId;

  // Workspace facts for search and grouping: one projection, keyed by workspace.
  const workspaceGroups = useWorkspaces({
    hosts: queryHosts,
    groupBy: (w) => ({ key: `${w.hostId}/${w.project.key}`, title: w.projectDisplayName }),
  });
  const projectOfWorkspace = useMemo(() => {
    const map = new Map<string, { key: string; title: string }>();
    for (const g of workspaceGroups) for (const ref of g.items) map.set(ref.key, { key: g.key, title: g.title ?? g.key });
    return map;
  }, [workspaceGroups]);

  const trimmed = query.trim();
  const matchingWorkspaces = useWorkspaces({
    hosts: queryHosts,
    where: (w) =>
      trimmed !== "" &&
      matchesQuery(trimmed, [w.projectDisplayName, w.name, w.title, w.branch, w.directory, ...w.labels]),
  });
  const workspaceHits = useMemo(() => new Set(matchingWorkspaces.map((ref) => ref.key)), [matchingWorkspaces]);
  const searchCandidates = useAgents({ hosts: queryHosts, where: isGridAgent });
  const conversation = useConversationSearch(searchCandidates, trimmed);

  const matchesAgent = (agent: PluginAgentSnapshot) =>
    trimmed === "" ||
    workspaceHits.has(agent.workspace.key) ||
    conversation.hits.has(agent.ref.key) ||
    matchesQuery(trimmed, [agent.title, agent.provider, agent.model, hostLabel(agent.hostId), ...Object.entries(agent.labels).flat()]);
  const matchesTerminal = (terminal: PluginTerminalSnapshot) =>
    trimmed === "" ||
    workspaceHits.has(terminal.workspace.key) ||
    matchesQuery(trimmed, [terminal.title, hostLabel(terminal.hostId)]);

  // Every filter except status: the status chips count within this set.
  const baseAgent = (agent: PluginAgentSnapshot) =>
    isGridAgent(agent) &&
    (session === null || (session === "sub") === isSubSession(agent)) &&
    (provider === null || agent.provider === provider) &&
    matchesAgent(agent);
  const showChats = kind !== "terminal";
  // Terminal status: Paseo's hook signal (waiting, finished), else the card's last screen reading.
  // Display, sort, filter and counts all use the same rule.
  const terminalAttention = useTerminalAttention(queryHosts);
  const screenStates = useScreenStates();
  const terminalStatus = (terminal: PluginTerminalSnapshot) =>
    terminalHookStatus(terminalAttention, terminal.hostId, terminal.ref.id);
  // Session and provider describe chats; picking Terminal sets every chat-only filter aside.
  const terminalsEligible = kind === "terminal" || (kind === null && session !== "sub" && provider === null);
  // Filtering uses what the card shows: the hook status, else the last screen reading.
  const shownTerminalStatus = (terminal: PluginTerminalSnapshot) =>
    terminalStatus(terminal) ?? screenStates.get(terminal.ref.key) ?? null;
  const terminalVisible = (terminal: PluginTerminalSnapshot) =>
    terminalsEligible &&
    matchesTerminal(terminal) &&
    (selectedStatus === null || shownTerminalStatus(terminal) === selectedStatus);

  const allAgents = useAgents({ where: isGridAgent });
  const allTerminals = useTerminals();
  const providerGroups = useAgents({ hosts: queryHosts, where: isGridAgent, groupBy: (agent) => agent.provider });
  const statusGroups = useAgents({
    hosts: queryHosts,
    where: baseAgent,
    groupBy: (agent) => agentStatusFilter(agent, live),
  });
  const agents = useAgents({
    hosts: queryHosts,
    where: (agent) =>
      showChats && baseAgent(agent) && statusVisible(selectedStatus, showIdle, agentStatusFilter(agent, live)),
    orderBy: compareAgents(sort, live),
  });
  const terminals = useTerminals({
    hosts: queryHosts,
    where: terminalVisible,
    orderBy: sort === "name" ? ["title", "asc"] : ["createdAt", "desc"],
  });

  const hostCounts = useMemo(() => {
    const counts = countByHost(allAgents);
    for (const [hostId, count] of countByHost(allTerminals)) counts.set(hostId, (counts.get(hostId) ?? 0) + count);
    return counts;
  }, [allAgents, allTerminals]);
  const terminalGroups = useTerminals({
    hosts: queryHosts,
    where: (terminal) => terminalsEligible && matchesTerminal(terminal),
    groupBy: (terminal) => shownTerminalStatus(terminal) ?? "none",
  });
  const statusCounts = useMemo(() => {
    const counts = new Map<AgentStatusFilter, number>();
    if (kind !== "terminal") for (const g of statusGroups) counts.set(g.key as AgentStatusFilter, g.items.length);
    for (const g of terminalGroups) {
      if (g.key !== "none") counts.set(g.key as AgentStatusFilter, (counts.get(g.key as AgentStatusFilter) ?? 0) + g.items.length);
    }
    return counts;
  }, [statusGroups, terminalGroups, kind]);
  const terminalCount = terminalGroups.reduce((sum, g) => sum + g.items.length, 0);
  // "All" counts the four radio statuses, plus idle while the Idle toggle is on.
  // Status counts include terminals with a status; "All" adds the terminals without one.
  const chatCount = statusGroups
    .filter((g) => g.key !== "idle" || showIdle)
    .reduce((sum, g) => sum + g.items.length, 0);
  const allCount = (kind === "terminal" ? 0 : chatCount) + (kind === "chat" ? 0 : terminalCount);

  // Terminals have no activity time, so they follow the chats in every sort order.
  // Status sort interleaves chats and terminals by status rank; other sorts keep terminals last
  // because terminals have no activity time.
  const agentStatusOf = useMemo(() => {
    const map = new Map<string, AgentStatusFilter>();
    for (const g of statusGroups) for (const ref of g.items) map.set(ref.key, g.key as AgentStatusFilter);
    return map;
  }, [statusGroups]);
  // Recomputed every render: terminal statuses live in mutable maps whose hooks re-render this screen.
  const chatItems: GridItem[] = agents.map((ref) => ({ kind: "agent" as const, ref }));
  const terminalItems: GridItem[] = terminals.map((ref) => ({ kind: "terminal" as const, ref }));
  const rank = (item: GridItem) => {
    const status =
      item.kind === "agent"
        ? agentStatusOf.get(item.ref.key)
        : (terminalHookStatus(terminalAttention, item.ref.hostId, item.ref.id) ?? screenStates.get(item.ref.key));
    return status ? STATUS_RANK[status] : NO_STATUS_RANK;
  };
  // Array sort is stable: within a rank, chats keep their recency order and come before terminals,
  // which keep their creation order.
  const items: GridItem[] =
    sort === "status"
      ? [...chatItems, ...terminalItems].sort((left, right) => rank(left) - rank(right))
      : [...chatItems, ...terminalItems];

  const multiHost = hosts.length > 1 && selectedHost === null;
  const labelOf = (hostId: string) => (multiHost && group !== "host" ? hostLabel(hostId) : null);
  const columns = layout.compact ? 1 : Math.max(1, Math.floor((width - 12) / (TILE_MIN_WIDTH + 12)));

  // Tiles carry their workspace in the ref-free snapshot, so group through the workspace of each item.
  const workspaceKeyOf = useWorkspaceKeys(items);
  const rows = useMemo(() => {
    const groupOf =
      group === "host"
        ? (item: GridItem) => ({ key: item.ref.hostId, title: hostLabel(item.ref.hostId) })
        : group === "project"
          ? (item: GridItem) =>
              projectOfWorkspace.get(workspaceKeyOf.get(item.ref.key) ?? "") ?? { key: "unknown", title: "Other" }
          : null;
    return buildRows(items, columns, groupOf);
    // hostLabel reads `hosts`, which is a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, columns, group, projectOfWorkspace, workspaceKeyOf, hosts]);

  // FlatList requires a stable viewability callback.
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<GridRow>[] }) => {
    const keys = new Set<string>();
    for (const token of viewableItems) {
      if (token.item.type === "tiles") for (const item of token.item.items) keys.add(item.ref.key);
    }
    setVisibleKeys(keys);
  }).current;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 1 }).current;

  const hostDot = (status: string) =>
    status === "online" ? colors.statusSuccess : status === "connecting" ? colors.statusWarning : colors.statusDanger;
  const nextSort = () => setPrefs({ sort: SORT_KEYS[(SORT_KEYS.indexOf(sort) + 1) % SORT_KEYS.length] ?? "status" });
  const nextGroup = () => setPrefs({ group: GROUPS[(GROUPS.indexOf(group) + 1) % GROUPS.length] ?? "none" });
  const divider = <View style={{ width: 1, height: 18, backgroundColor: colors.border, marginHorizontal: 2 }} />;
  const row = { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 6, alignItems: "center" as const };
  const providers = providerGroups.map((g) => g.key);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: 12, paddingTop: 12, gap: 8 }}>
        <View style={row}>
          <Chip
            theme={theme}
            label="All"
            count={[...hostCounts.values()].reduce((sum, count) => sum + count, 0)}
            selected={selectedHost === null}
            onPress={() => setPrefs({ host: null })}
          />
          {hosts.map((host) => (
            <Chip
              key={host.serverId}
              theme={theme}
              label={host.status === "online" ? host.label : `${host.label} (${host.status})`}
              count={host.status === "online" ? (hostCounts.get(host.serverId) ?? 0) : undefined}
              dotColor={hostDot(host.status)}
              selected={selectedHost === host.serverId}
              disabled={host.status !== "online"}
              onPress={() => setPrefs({ host: host.serverId })}
            />
          ))}
        </View>

        <View style={row}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search titles, projects, branches, conversations…"
            placeholderTextColor={colors.foregroundMuted}
            accessibilityLabel="Search sessions"
            autoCorrect={false}
            autoCapitalize="none"
            style={{
              flexGrow: 1,
              flexBasis: layout.compact ? "100%" : 220,
              color: colors.foreground,
              backgroundColor: colors.surface1,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 5,
              fontSize: 12,
            }}
          />
          {conversation.searching ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>Searching…</Text> : null}
          <Chip theme={theme} label="All" selected={kind === null} onPress={() => setPrefs({ kind: null })} />
          <Chip theme={theme} label={KIND_LABEL.chat} count={chatCount} selected={kind === "chat"} onPress={() => setPrefs({ kind: "chat" })} />
          <Chip
            theme={theme}
            label={KIND_LABEL.terminal}
            tint={statusColor(theme, "terminal")}
            selected={kind === "terminal"}
            onPress={() => setPrefs({ kind: "terminal" })}
          />
          {divider}
          <Chip theme={theme} label="All" selected={session === null} onPress={() => setPrefs({ session: null })} />
          <Chip theme={theme} label={SESSION_LABEL.main} selected={session === "main"} onPress={() => setPrefs({ session: "main" })} />
          <Chip theme={theme} label={SESSION_LABEL.sub} selected={session === "sub"} onPress={() => setPrefs({ session: "sub" })} />
          {divider}
          <Chip theme={theme} label={`Sort: ${SORT_LABEL[sort]}`} selected={false} onPress={nextSort} />
          <Chip theme={theme} label={`Group: ${GROUP_LABEL[group]}`} selected={group !== "none"} onPress={nextGroup} />
          {divider}
          {DENSITIES.map((option) => (
            <Chip
              key={option}
              theme={theme}
              label={DENSITY_LABEL[option]}
              selected={density === option}
              onPress={() => setPrefs({ density: option })}
            />
          ))}
        </View>

        <View style={row}>
          <Chip
            theme={theme}
            label="All"
            count={allCount}
            selected={selectedStatus === null}
            onPress={() => setPrefs({ status: null })}
          />
          {STATUS_FILTERS.map((filter) => (
            <Chip
              key={filter}
              theme={theme}
              label={STATUS_LABEL[filter]}
              count={statusCounts.get(filter) ?? 0}
              dotColor={statusColor(theme, filter)}
              tint={statusColor(theme, filter)}
              selected={selectedStatus === filter}
              onPress={() => setPrefs({ status: filter })}
            />
          ))}
          {divider}
          <Chip
            theme={theme}
            label={STATUS_LABEL.idle}
            count={statusCounts.get("idle") ?? 0}
            dotColor={statusColor(theme, "idle")}
            tint={statusColor(theme, "idle")}
            selected={showIdle}
            onPress={() => setPrefs({ showIdle: !showIdle })}
          />
          {providers.length > 1 ? (
            <>
              {divider}
              <Chip theme={theme} label="All" selected={provider === null} onPress={() => setPrefs({ provider: null })} />
              {providers.map((name) => (
                <Chip
                  key={name}
                  theme={theme}
                  label={name}
                  leading={<ProviderIcon provider={name} size={12} color={colors.foreground} />}
                  selected={provider === name}
                  onPress={() => setPrefs({ provider: name })}
                />
              ))}
            </>
          ) : null}
        </View>
      </View>

      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {items.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, padding: 24, textAlign: "center" }}>
            {conversation.searching
              ? "Searching conversations…"
              : trimmed
                ? `No sessions match "${trimmed}".`
                : "No sessions match these filters."}
          </Text>
        ) : width > 0 ? (
          <FlatList
            data={rows}
            keyExtractor={(row) => row.key}
            contentContainerStyle={{ padding: 6 }}
            keyboardShouldPersistTaps="handled"
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            // Tiles read these through renderItem; FlatList re-renders rows only when extraData changes.
            extraData={{ live, density, now, visibleKeys, appActive, columns, multiHost, group }}
            renderItem={({ item: gridRow }) =>
              gridRow.type === "header" ? (
                <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", paddingHorizontal: 8, paddingTop: 12, paddingBottom: 2 }}>
                  {gridRow.title}
                  <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${gridRow.count}`}</Text>
                </Text>
              ) : (
                <View style={{ flexDirection: "row" }}>
                  {gridRow.items.map((item) => {
                    const active = appActive && visibleKeys.has(item.ref.key);
                    const common = { theme, density, active, hostLabel: labelOf(item.ref.hostId), navigation };
                    // A fixed share per column keeps a short last row from stretching its tiles.
                    return (
                      <View key={item.ref.key} style={{ width: `${100 / columns}%` }}>
                        {item.kind === "agent" ? (
                          <AgentTile agent={item.ref} now={now} live={live} pluginHostId={host.id} {...common} />
                        ) : (
                          <TerminalTile terminal={item.ref} {...common} />
                        )}
                      </View>
                    );
                  })}
                </View>
              )
            }
          />
        ) : null}
      </View>
    </View>
  );
}

/** Workspace key of each grid item, for grouping by project. */
function useWorkspaceKeys(items: readonly GridItem[]): ReadonlyMap<string, string> {
  const agentWorkspaces = useAgents({ groupBy: (agent) => agent.workspace.key });
  const terminalWorkspaces = useTerminals({ groupBy: (terminal) => terminal.workspace.key });
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const g of agentWorkspaces) for (const ref of g.items) map.set(ref.key, g.key);
    for (const g of terminalWorkspaces) for (const ref of g.items) map.set(ref.key, g.key);
    return map;
    // `items` only signals that membership may have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentWorkspaces, terminalWorkspaces, items]);
}
