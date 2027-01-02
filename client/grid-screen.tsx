import type { PluginAgentSnapshot, PluginTerminalSnapshot } from "@getpaseo/plugin";
import {
  useAgents,
  useHosts,
  useSettings,
  useTerminals,
  useWorkspaces,
  type AgentRef,
  type PluginScreenProps,
  type TerminalRef,
} from "@getpaseo/plugin/client";
import { FlatList, Icon, ProviderIcon, TextInput } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Text, View, type FlatList as NativeFlatList, type ViewToken } from "react-native";
import { AgentTile } from "./agent-tile";
import { AnswerDialog, type OpenRequest } from "./answer-actions";
import { DashboardChip, DashboardView } from "./dashboard-view";
import { splitByCache } from "./cache-model";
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
import { STALL_SETTINGS } from "../shared/stall";
import { LobbyFloorView } from "./lobby-floor-view";
import { LobbyView } from "./lobby-view";
import { statusColor } from "./palette";
import { CacheSortChip } from "./session-parts";
import { TerminalTile } from "./terminal-tile";
import { PanoramaView } from "./panorama-view";
import { PinboardView } from "./pinboard-view";
import { PinsProvider } from "./pins";
import { ProjectsView } from "./projects-view";
import { TILE_MIN_WIDTH } from "./tile";
import { TimelineView, type TimelineTarget } from "./timeline-screen";
import { useAppActive } from "./use-app-active";
import { useCacheTimes } from "./use-cache-times";
import { useNow } from "./use-now";
import { useConversationSearch } from "./use-conversation-search";
import { showView, useGridPreferences, type GridPreferences, type GridViewName } from "./use-grid-preferences";
import { useScreenStates } from "./terminal-screen-state";
import { useHostAgents, type AgentLiveMap } from "./use-host-agents";
import { nextWaitingScreen, waitingQueue } from "./waiting-queue";
import { terminalHookStatus, useTerminalAttention } from "./use-terminal-attention";
import { workspaceProject } from "./workspace-project";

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

const filterRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

export function GridScreen(props: PluginScreenProps) {
  return (
    <PinsProvider>
      <SessionScreen {...props} />
    </PinsProvider>
  );
}

function SessionScreen(props: PluginScreenProps) {
  const { theme, layout, navigation, params, host, openScreen } = props;
  const { colors } = theme;
  const hosts = useHosts();
  const [prefs, setPrefs] = useGridPreferences();
  const { session, status: selectedStatus, showIdle, showClosed, provider, sort, lobby, lobbyLayout } = prefs;
  const [query, setQuery] = useState("");
  /** Set when a project card opens the timeline; any other way in keeps the timeline's own filters. */
  const [timelineTarget, setTimelineTarget] = useState<TimelineTarget | null>(null);
  const gridOffset = useRef(0);
  const appActive = useAppActive();

  const statusParam = params.status;
  const viewParam = params.view;
  const pressedAt = params.at;
  useEffect(() => {
    if (statusParam && (STATUS_FILTERS as readonly string[]).includes(statusParam)) {
      gridOffset.current = 0;
      setPrefs({ status: statusParam as RadioStatus, kind: null, session: null, provider: null, ...showView("grid") });
    }
    if (viewParam === "grid" || viewParam === "projects" || viewParam === "timeline" || viewParam === "pinboard" || viewParam === "dashboard") {
      setTimelineTarget(null);
      setPrefs(showView(viewParam));
    }
  }, [statusParam, viewParam, pressedAt, setPrefs]);
  const openView = (view: GridViewName, target: TimelineTarget | null = null) => {
    setTimelineTarget(target);
    setPrefs(showView(view));
  };

  const onlineHostIds = useMemo(() => hosts.filter((h) => h.status === "online").map((h) => h.serverId), [hosts]);
  // A saved host that is offline or gone falls back to all hosts.
  const selectedHost = prefs.host !== null && onlineHostIds.includes(prefs.host) ? prefs.host : null;
  const queryHosts = useMemo(
    () => (selectedHost === null ? onlineHostIds : [selectedHost]),
    [selectedHost, onlineHostIds],
  );
  // Every host, whatever the host filter is: "Next waiting" counts them all.
  const live = useHostAgents(onlineHostIds, appActive);
  const waitingCount = waitingQueue(live).length;
  const hostLabel = useCallback(
    (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId,
    [hosts],
  );

  const trimmed = query.trim();
  const matchingWorkspaces = useWorkspaces({
    hosts: queryHosts,
    where: (w) =>
      trimmed !== "" &&
      matchesQuery(trimmed, [w.projectDisplayName, w.name, w.title, w.branch, w.directory, ...w.labels]),
  });
  const workspaceHits = useMemo(() => new Set(matchingWorkspaces.map((ref) => ref.key)), [matchingWorkspaces]);
  const countableAgent = (agent: PluginAgentSnapshot) => isGridAgent(agent, !lobby);
  const searchCandidates = useAgents({ hosts: queryHosts, where: countableAgent });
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
    countableAgent(agent) &&
    (session === null || (session === "sub") === isSubSession(agent)) &&
    (provider === null || agent.provider === provider) &&
    matchesAgent(agent);
  const allAgents = useAgents({ where: (agent) => isGridAgent(agent, !lobby && showClosed) });
  const providerGroups = useAgents({ hosts: queryHosts, where: countableAgent, groupBy: (agent) => agent.provider });
  const statusGroups = useAgents({
    hosts: queryHosts,
    where: baseAgent,
    groupBy: (agent) => agentStatusFilter(agent, live),
  });
  const agents = useAgents({
    hosts: queryHosts,
    where: (agent) =>
      baseAgent(agent) && statusVisible(selectedStatus, prefs, agentStatusFilter(agent, live)),
    orderBy: lobby ? undefined : compareAgents(sort, live),
  });

  const providers = providerGroups.map((group) => group.key);
  const agentCounts = useMemo(
    () => new Map(statusGroups.map((group) => [group.key as AgentStatusFilter, group.items.length])),
    [statusGroups],
  );
  // "All" counts sessions visible when no radio status is selected.
  const chatCount = statusGroups
    .reduce((sum, g) => sum + (statusVisible(null, prefs, g.key as AgentStatusFilter) ? g.items.length : 0), 0);
  const allAgentCounts = countByHost(allAgents);
  const divider = <View style={{ width: 1, height: 18, backgroundColor: colors.border, marginHorizontal: 2 }} />;

  function hostFilters(counts: ReadonlyMap<string, number>) {
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    const hostDot = (status: string) =>
      status === "online" ? colors.statusSuccess : status === "connecting" ? colors.statusWarning : colors.statusDanger;
    return (
      <View style={filterRow}>
        <Chip
          theme={theme}
          label="All"
          count={total}
          selected={selectedHost === null}
          onPress={() => setPrefs({ host: null })}
        />
        {hosts.map((host) => (
          <Chip
            key={host.serverId}
            theme={theme}
            label={host.status === "online" ? host.label : `${host.label} (${host.status})`}
            count={host.status === "online" ? (counts.get(host.serverId) ?? 0) : undefined}
            dotColor={hostDot(host.status)}
            selected={selectedHost === host.serverId}
            disabled={host.status !== "online"}
            onPress={() => setPrefs({ host: host.serverId })}
          />
        ))}
        <View style={[filterRow, { marginLeft: "auto", flexShrink: 1 }]}>
          {lobby ? (
            <>
              <Chip theme={theme} label="Rooms" selected={lobbyLayout === "rooms"} onPress={() => setPrefs({ lobbyLayout: "rooms" })} />
              <Chip theme={theme} label="Floors" selected={lobbyLayout === "floors"} onPress={() => setPrefs({ lobbyLayout: "floors" })} />
            </>
          ) : null}
          {waitingCount > 0 ? (
            <Chip
              theme={theme}
              label="Next waiting"
              count={waitingCount}
              leading={<Icon name="BellRing" size={13} color={colors.statusWarning} />}
              selected={false}
              onPress={() => openScreen(nextWaitingScreen())}
            />
          ) : null}
          <DashboardChip theme={theme} onPress={() => openView("dashboard")} />
          <Chip
            theme={theme}
            label="Pinboard"
            leading={<Icon name="Pin" size={13} color={colors.accent} />}
            selected={false}
            onPress={() => openView("pinboard")}
          />
          <Chip
            theme={theme}
            label="Projects"
            leading={<Icon name="Folder" size={13} color={colors.accent} />}
            selected={false}
            onPress={() => openView("projects")}
          />
          <Chip
            theme={theme}
            label="Timeline"
            leading={<Icon name="CalendarClock" size={13} color={colors.accent} />}
            selected={false}
            onPress={() => openView("timeline")}
          />
          <Chip
            theme={theme}
            label="Stats"
            leading={<Icon name="BarChart3" size={13} color={colors.accent} />}
            selected={false}
            onPress={() => openScreen({ screenId: "stats" })}
          />
          <Chip
            theme={theme}
            label={lobby ? "Show Grid" : "Show Lobby"}
            leading={<Icon name={lobby ? "LayoutGrid" : "Users"} size={13} color={colors.accent} />}
            selected={false}
            onPress={() => openView(lobby ? "grid" : "lobby")}
          />
        </View>
      </View>
    );
  }

  const searchField = (
    <>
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
    </>
  );
  const sessionChips = (
    <>
      <Chip theme={theme} label="All" selected={session === null} onPress={() => setPrefs({ session: null })} />
      <Chip theme={theme} label={SESSION_LABEL.main} selected={session === "main"} onPress={() => setPrefs({ session: "main" })} />
      <Chip theme={theme} label={SESSION_LABEL.sub} selected={session === "sub"} onPress={() => setPrefs({ session: "sub" })} />
    </>
  );

  function statusFilters(statusCounts: ReadonlyMap<AgentStatusFilter, number>, allCount: number) {
    return (
      <View style={filterRow}>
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
        {!lobby && prefs.kind !== "terminal" ? (
          <Chip
            theme={theme}
            label={STATUS_LABEL.closed}
            count={statusCounts.get("closed") ?? 0}
            leading={<Icon name="History" size={12} color={statusColor(theme, "closed")} />}
            tint={statusColor(theme, "closed")}
            selected={showClosed}
            onPress={() => setPrefs({ showClosed: !showClosed })}
          />
        ) : null}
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
    );
  }

  if (prefs.timeline) {
    return (
      <TimelineView
        theme={theme}
        layout={layout}
        navigation={navigation}
        onShowDashboard={() => openView("dashboard")}
        target={timelineTarget}
        onShowGrid={() => openView("grid")}
        onShowProjects={() => openView("projects")}
        onShowPinboard={() => openView("pinboard")}
      />
    );
  }
  if (prefs.panorama !== null) {
    return <PanoramaView key={prefs.panorama} theme={theme} layout={layout} navigation={navigation} project={prefs.panorama} onShowProjects={() => openView("projects")} />;
  }
  if (prefs.projects) {
    return (
      <ProjectsView
        theme={theme}
        layout={layout}
        navigation={navigation}
        onShowDashboard={() => openView("dashboard")}
        host={prefs.host}
        onHost={(serverId) => setPrefs({ host: serverId })}
        onOpen={(target) => openView("timeline", target)}
        onOpenPanorama={(project) => setPrefs(showView("panorama", project))}
        onShowGrid={() => openView("grid")}
        onShowTimeline={() => openView("timeline")}
        onShowPinboard={() => openView("pinboard")}
      />
    );
  }
  if (prefs.dashboard) {
    return (
      <DashboardView
        theme={theme}
        layout={layout}
        navigation={navigation}
        onShowGrid={() => openView("grid")}
        onShowProjects={() => openView("projects")}
        onShowTimeline={() => openView("timeline")}
        onShowPinboard={() => openView("pinboard")}
      />
    );
  }
  if (prefs.pinboard) {
    return (
      <PinboardView
        theme={theme}
        layout={layout}
        navigation={navigation}
        onShowDashboard={() => openView("dashboard")}
        host={host}
        density={prefs.density}
        live={live}
        appActive={appActive}
        onShowGrid={() => openView("grid")}
        onShowProjects={() => openView("projects")}
        onShowTimeline={() => openView("timeline")}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      {lobby ? (
        <>
          <View style={{ paddingHorizontal: 12, paddingTop: 12, gap: 8 }}>
            {hostFilters(allAgentCounts)}
            <View style={filterRow}>
              {searchField}
              {sessionChips}
            </View>
            {statusFilters(agentCounts, chatCount)}
          </View>
          {lobbyLayout === "rooms" ? (
            <LobbyView
              theme={theme}
              navigation={navigation}
              hostIds={queryHosts}
              hostLabel={hostLabel}
              showHostLabel={selectedHost === null && hosts.length > 1}
              matchingAgents={agents}
              live={live}
              searching={conversation.searching}
            />
          ) : (
            <LobbyFloorView
              theme={theme}
              navigation={navigation}
              hostIds={queryHosts}
              hostLabel={hostLabel}
              matchingAgents={agents}
              live={live}
              searching={conversation.searching}
            />
          )}
        </>
      ) : (
        <GridView
          theme={theme}
          layout={layout}
          navigation={navigation}
          host={host}
          prefs={prefs}
          setPrefs={setPrefs}
          agents={agents}
          agentCounts={agentCounts}
          allAgentCounts={allAgentCounts}
          statusGroups={statusGroups}
          chatCount={chatCount}
          live={live}
          appActive={appActive}
          queryHosts={queryHosts}
          hostLabel={hostLabel}
          multiHost={selectedHost === null && hosts.length > 1}
          matchesTerminal={matchesTerminal}
          trimmed={trimmed}
          searching={conversation.searching}
          searchField={searchField}
          sessionChips={sessionChips}
          divider={divider}
          hostFilters={hostFilters}
          statusFilters={statusFilters}
          gridOffset={gridOffset}
        />
      )}
    </View>
  );
}

interface GridViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation" | "host"> {
  prefs: GridPreferences;
  setPrefs: (patch: Partial<GridPreferences>) => void;
  agents: readonly AgentRef[];
  agentCounts: ReadonlyMap<AgentStatusFilter, number>;
  allAgentCounts: ReadonlyMap<string, number>;
  statusGroups: readonly { key: string; items: readonly AgentRef[] }[];
  chatCount: number;
  live: AgentLiveMap;
  appActive: boolean;
  queryHosts: readonly string[];
  hostLabel: (id: string) => string;
  multiHost: boolean;
  matchesTerminal: (terminal: PluginTerminalSnapshot) => boolean;
  trimmed: string;
  searching: boolean;
  searchField: ReactNode;
  sessionChips: ReactNode;
  divider: ReactNode;
  hostFilters: (counts: ReadonlyMap<string, number>) => ReactNode;
  statusFilters: (counts: ReadonlyMap<AgentStatusFilter, number>, allCount: number) => ReactNode;
  gridOffset: RefObject<number>;
}

function GridView({
  theme, layout, navigation, host, prefs, setPrefs, agents, agentCounts, allAgentCounts, statusGroups, chatCount,
  live, appActive, queryHosts, hostLabel, multiHost, matchesTerminal, trimmed, searching, searchField, sessionChips,
  divider, hostFilters, statusFilters, gridOffset,
}: GridViewProps) {
  const { colors } = theme;
  const { kind, session, status: selectedStatus, provider, sort, cacheSort, group, density } = prefs;
  const [width, setWidth] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [visibleKeys, setVisibleKeys] = useState<ReadonlySet<string>>(() => new Set());
  const stall = useSettings(STALL_SETTINGS);
  const stallMinutes = stall.status === "ready" ? stall.values.minutes : 0;
  // Kept here, not in the card: a card is remounted when the list reorders, and a draft would be lost.
  const [reviewing, setReviewing] = useState<OpenRequest | null>(null);
  const now = useNow(density !== "simple" && appActive);
  const caches = useCacheTimes(appActive);
  const list = useRef<NativeFlatList<GridRow>>(null);
  const restoreOffset = useRef(gridOffset.current);

  // Workspace projects for the grid’s optional grouping.
  const workspaceGroups = useWorkspaces({
    hosts: queryHosts,
    groupBy: (w) => {
      const project = workspaceProject(w);
      return { key: `${w.hostId}/${project.key}`, title: project.title };
    },
  });
  const projectOfWorkspace = useMemo(() => {
    const map = new Map<string, { key: string; title: string }>();
    for (const g of workspaceGroups) for (const ref of g.items) map.set(ref.key, { key: g.key, title: g.title ?? g.key });
    return map;
  }, [workspaceGroups]);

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

  const terminals = useTerminals({
    hosts: queryHosts,
    where: terminalVisible,
    orderBy: sort === "name" ? ["title", "asc"] : ["createdAt", "desc"],
  });

  const terminalGroups = useTerminals({
    hosts: queryHosts,
    where: (terminal) => terminalsEligible && matchesTerminal(terminal),
    groupBy: (terminal) => shownTerminalStatus(terminal) ?? "none",
  });
  const statusCounts = useMemo(() => {
    const counts = kind === "terminal" ? new Map<AgentStatusFilter, number>() : new Map(agentCounts);
    for (const g of terminalGroups) {
      if (g.key !== "none") counts.set(g.key as AgentStatusFilter, (counts.get(g.key as AgentStatusFilter) ?? 0) + g.items.length);
    }
    return counts;
  }, [agentCounts, terminalGroups, kind]);
  const terminalCount = terminalGroups.reduce((sum, g) => sum + g.items.length, 0);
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
  const chatItems: GridItem[] = (kind === "terminal" ? [] : agents).map((ref) => ({ kind: "agent" as const, ref }));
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
  const sorted: GridItem[] =
    sort === "status"
      ? [...chatItems, ...terminalItems].sort((left, right) => rank(left) - rank(right))
      : [...chatItems, ...terminalItems];
  const { cached, rest } = splitByCache(sorted, cacheSort, (item) => (item.kind === "agent" ? caches.live.get(item.ref.id) : undefined));
  const items = [...cached, ...rest];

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
  }, [items, columns, group, projectOfWorkspace, workspaceKeyOf, hostLabel]);

  // FlatList requires a stable viewability callback.
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<GridRow>[] }) => {
    const keys = new Set<string>();
    for (const token of viewableItems) {
      if (token.item.type === "tiles") for (const item of token.item.items) keys.add(item.ref.key);
    }
    setVisibleKeys(keys);
  }).current;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 1 }).current;

  const nextSort = () => setPrefs({ sort: SORT_KEYS[(SORT_KEYS.indexOf(sort) + 1) % SORT_KEYS.length] ?? "status" });
  const nextGroup = () => setPrefs({ group: GROUPS[(GROUPS.indexOf(group) + 1) % GROUPS.length] ?? "none" });

  const allTerminals = useTerminals();
  const hostCounts = new Map(allAgentCounts);
  for (const [hostId, count] of countByHost(allTerminals)) {
    hostCounts.set(hostId, (hostCounts.get(hostId) ?? 0) + count);
  }

  return (
    <>
      <View style={{ paddingHorizontal: 12, paddingTop: 12, gap: 8 }}>
        {hostFilters(hostCounts)}
        <View style={filterRow}>
          {searchField}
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
          {sessionChips}
          {divider}
          <Chip theme={theme} label={`Sort: ${SORT_LABEL[sort]}`} selected={false} onPress={nextSort} />
          {caches.available || cacheSort !== null ? (
            <CacheSortChip theme={theme} sort={cacheSort} onSort={(next) => setPrefs({ cacheSort: next })} />
          ) : null}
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

        {statusFilters(statusCounts, allCount)}
      </View>

      <View style={{ flex: 1 }} onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width);
        setViewportHeight(event.nativeEvent.layout.height);
      }}>
        {items.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, padding: 24, textAlign: "center" }}>
            {searching
              ? "Searching conversations…"
              : trimmed
                ? `No sessions match "${trimmed}".`
                : "No sessions match these filters."}
          </Text>
        ) : width > 0 ? (
          <FlatList
            ref={list}
            data={rows}
            onContentSizeChange={(_, height) => {
              const offset = restoreOffset.current;
              const grid = list.current;
              if (!grid || offset === 0 || viewportHeight === 0 || height === 0) return;
              const maxOffset = Math.max(0, height - viewportHeight);
              restoreOffset.current = 0;
              gridOffset.current = Math.max(0, Math.min(offset, maxOffset));
              grid.scrollToOffset({ offset: gridOffset.current, animated: false });
            }}
            onScroll={(event) => {
              // A delayed scroll event from a closed grid can report zero after its ref clears.
              if (list.current && restoreOffset.current === 0) {
                gridOffset.current = event.nativeEvent.contentOffset.y;
              }
            }}
            scrollEventThrottle={32}
            keyExtractor={(row) => row.key}
            contentContainerStyle={{ padding: 6 }}
            keyboardShouldPersistTaps="handled"
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            // Tiles read these through renderItem; FlatList re-renders rows only when extraData changes.
            extraData={{ live, caches, density, now, visibleKeys, appActive, columns, multiHost, group }}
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
                          <AgentTile agent={item.ref} now={now} live={live} caches={caches.live} stallMinutes={stallMinutes} onReview={setReviewing} pluginHostId={host.id} {...common} />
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
      {reviewing ? (
        <AnswerDialog key={reviewing.pending.id} {...reviewing} live={live} theme={theme} onClose={() => setReviewing(null)} />
      ) : null}
    </>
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
