import type { PluginTerminalSnapshot } from "@getpaseo/plugin";
import { useAgents, useSettings, useTerminals, useWorkspaces, type AgentRef, type PluginScreenProps, type TerminalRef } from "@getpaseo/plugin/client";
import { FlatList, Icon, ProviderIcon, TextInput } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Text, View, type ViewToken } from "react-native";
import type { z } from "zod";
import { PINBOARD_PREFERENCES } from "../shared/preferences";
import { STALL_SETTINGS } from "../shared/stall";
import { AgentTile } from "./agent-tile";
import { AnswerDialog, type OpenRequest } from "./answer-actions";
import { splitByCache } from "./cache-model";
import { Chip } from "./chip";
import { DashboardChip } from "./dashboard-view";
import { KIND_LABEL, matchesQuery, type Density } from "./filters";
import { projectColor, providerColor } from "./palette";
import { PinButton, usePins } from "./pins";
import { agentPinKey, filterPins, pinItems, sortPins, terminalPinKey, type PinFacts, type PinItem, type PinSort } from "./pins-model";
import { CacheSortChip, SessionNotices, STATE_LABEL, stateColor } from "./session-parts";
import { TerminalTile } from "./terminal-tile";
import { StatusRing, TILE_MIN_WIDTH, TileFrame } from "./tile";
import { useScreenStates } from "./terminal-screen-state";
import type { SessionRow, SessionState } from "./timeline-model";
import { modelLabel } from "./tool-detail";
import { useCacheTimes } from "./use-cache-times";
import { useDevicePreferences } from "./use-device-preferences";
import type { AgentLiveMap } from "./use-host-agents";
import { useLiveSessions } from "./use-live-sessions";
import { useNow } from "./use-now";
import { terminalHookStatus, useTerminalAttention } from "./use-terminal-attention";
import { workspaceProject } from "./workspace-project";

type Item = PinItem<AgentRef, TerminalRef>;
/** A card with what it is filtered, sorted and searched by. */
type Pin = PinFacts & { item: Item; search: readonly (string | null)[] };
type Row = { key: string; items: Item[] };

type Preferences = z.infer<typeof PINBOARD_PREFERENCES.schema>;
const NO_FILTERS = { host: null, kind: null, state: null, project: null };
const DEFAULTS: Preferences = { ...NO_FILTERS, sort: "pinned", cacheSort: null };

const KINDS = ["chat", "terminal"] as const;
const STATES: readonly SessionState[] = ["waiting", "error", "running", "finished", "open", "archived"];
/** The words on the grid's cards, where an open session is marked Idle or Closed. */
const STATE_FILTER_LABEL: Record<SessionState, string> = { ...STATE_LABEL, finished: "Finished", open: "Idle or closed" };
const SORTS: readonly PinSort[] = ["pinned", "status", "recent", "name"];
const SORT_LABEL: Record<PinSort, string> = { pinned: "Latest pin", status: "Status", recent: "Recent", name: "Name" };

const filterRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

interface PinboardViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation" | "host"> {
  density: Density;
  live: AgentLiveMap;
  appActive: boolean;
  onShowDashboard: () => void;
  onShowGrid: () => void;
  onShowProjects: () => void;
  onShowTimeline: () => void;
}

/** The pinned sessions of every host as the grid's cards. Its filters are its own, not the grid's. */
export function PinboardView({
  theme, layout, navigation, host, density, live, appActive, onShowDashboard, onShowGrid, onShowProjects, onShowTimeline,
}: PinboardViewProps) {
  const { colors } = theme;
  const { keys, status } = usePins();
  const sessions = useLiveSessions();
  const { hosts, onlineHostIds, rows, loading } = sessions;
  const [width, setWidth] = useState(0);
  const [visibleKeys, setVisibleKeys] = useState<ReadonlySet<string>>(() => new Set());
  // Kept here, not in the card, as in the grid: a remounted card would lose a draft.
  const [reviewing, setReviewing] = useState<OpenRequest | null>(null);
  const stall = useSettings(STALL_SETTINGS);
  const stallMinutes = stall.status === "ready" ? stall.values.minutes : 0;
  const caches = useCacheTimes(appActive);
  const now = useNow(density !== "simple" && appActive);

  const pinned = new Set(keys);
  // The app keeps the sessions of a host that lost its connection, but a live card cannot read them.
  const agents = useAgents({ hosts: onlineHostIds, where: (agent) => pinned.has(agentPinKey(agent.hostId, agent.id)) });
  const terminals = useTerminals({ hosts: onlineHostIds, where: (terminal) => pinned.has(terminalPinKey(terminal.hostId, terminal.ref.id)) });
  const { items, missing } = pinItems(
    keys,
    new Map(agents.map((ref) => [agentPinKey(ref.hostId, ref.id), ref])),
    new Map(terminals.map((ref) => [terminalPinKey(ref.hostId, ref.id), ref])),
    rows,
  );
  const unreachable = hosts.filter((h) => h.status !== "online" && missing.has(h.serverId));

  const hostLabel = (hostId: string) => (hosts.length > 1 ? (hosts.find((h) => h.serverId === hostId)?.label ?? hostId) : null);

  const [prefs, setPrefs] = useDevicePreferences(PINBOARD_PREFERENCES, DEFAULTS);
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const terminalFacts = useTerminalFacts(onlineHostIds, pinned);
  const rowOf = new Map(rows.filter((row) => pinned.has(row.key)).map((row) => [row.key, row]));
  const pins = items.map((item): Pin => {
    const hostId = item.kind === "stored" ? item.row.hostId : item.ref.hostId;
    const label = hosts.find((h) => h.serverId === hostId)?.label ?? null;
    if (item.kind === "terminal") {
      const { title = "", project = null, state = null } = terminalFacts.get(item.key) ?? {};
      return { item, key: item.key, hostId, kind: "terminal", state, project, title, at: null, search: [title, project, label] };
    }
    const row = rowOf.get(item.key);
    const search = row ? [row.title, row.project, row.workspace, row.branch, row.provider, row.model, ...row.labels, label] : [label];
    return {
      item, key: item.key, hostId, kind: "chat", search,
      state: row?.state ?? null, project: row?.project ?? null, title: row?.title ?? "", at: row?.at ?? null,
    };
  });
  // A host that was removed falls back to all.
  const chosenHost = prefs.host !== null && hosts.some((h) => h.serverId === prefs.host) ? prefs.host : null;
  const filters = { ...prefs, host: chosenHost };
  const found = trimmed === "" ? pins : pins.filter((pin) => matchesQuery(trimmed, pin.search));
  const { cached, rest } = splitByCache(sortPins(filterPins(found, filters), prefs.sort), prefs.cacheSort, ({ item }) =>
    item.kind === "agent" ? caches.live.get(item.ref.id) : undefined,
  );
  const shown = [...cached, ...rest];
  const within = {
    host: filterPins(found, filters, "host"),
    kind: filterPins(found, filters, "kind"),
    state: filterPins(found, filters, "state"),
    project: filterPins(found, filters, "project"),
  };
  // From every pin, so a chip does not vanish when another filter empties it.
  const projects = [...new Set([...pins.map((pin) => pin.project), prefs.project])].filter((name) => name !== null).sort((a, b) => a.localeCompare(b));
  const filtered = trimmed !== "" || chosenHost !== null || prefs.kind !== null || prefs.state !== null || prefs.project !== null;
  const clear = () => {
    setQuery("");
    setPrefs(NO_FILTERS);
  };
  const columns = layout.compact ? 1 : Math.max(1, Math.floor((width - 12) / (TILE_MIN_WIDTH + 12)));
  const cardRows: Row[] = Array.from({ length: Math.ceil(shown.length / columns) }, (_, index) => {
    const slice = shown.slice(index * columns, (index + 1) * columns).map((pin) => pin.item);
    return { key: slice[0]!.key, items: slice };
  });

  // FlatList requires a stable viewability callback.
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
    setVisibleKeys(new Set(viewableItems.flatMap((token) => token.item.items.map((item) => item.key))));
  }).current;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 1 }).current;

  const action = (label: string, icon: string, onPress: () => void) => (
    <Chip theme={theme} label={label} leading={<Icon name={icon} size={13} color={colors.accent} />} selected={false} onPress={onPress} />
  );
  const divider = <View style={{ width: 1, height: 18, backgroundColor: colors.border, marginHorizontal: 2 }} />;
  const filterBar = (
    <>
      <View style={filterRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search titles, projects, workspaces, branches…"
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel="Search pinned sessions"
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
        {hosts.length > 1 ? (
          <>
            <Chip theme={theme} label="All hosts" count={within.host.length} selected={chosenHost === null} onPress={() => setPrefs({ host: null })} />
            {hosts.map(({ serverId, label, status: hostStatus }) => (
              <Chip
                key={serverId}
                theme={theme}
                label={label}
                count={within.host.filter((pin) => pin.hostId === serverId).length}
                dotColor={hostStatus === "online" ? colors.statusSuccess : colors.statusDanger}
                selected={chosenHost === serverId}
                onPress={() => setPrefs({ host: serverId })}
              />
            ))}
            {divider}
          </>
        ) : null}
        <Chip theme={theme} label="All types" selected={prefs.kind === null} onPress={() => setPrefs({ kind: null })} />
        {KINDS.map((kind) => (
          <Chip
            key={kind}
            theme={theme}
            label={KIND_LABEL[kind]}
            count={within.kind.filter((pin) => pin.kind === kind).length}
            selected={prefs.kind === kind}
            onPress={() => setPrefs({ kind })}
          />
        ))}
      </View>
      <View style={filterRow}>
        <Chip theme={theme} label="All" count={within.state.length} selected={prefs.state === null} onPress={() => setPrefs({ state: null })} />
        {STATES.map((state) => (
          <Chip
            key={state}
            theme={theme}
            label={STATE_FILTER_LABEL[state]}
            count={within.state.filter((pin) => pin.state === state).length}
            dotColor={stateColor(theme, state)}
            tint={stateColor(theme, state)}
            selected={prefs.state === state}
            onPress={() => setPrefs({ state })}
          />
        ))}
        {divider}
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>Sort</Text>
        {SORTS.map((sort) => (
          <Chip key={sort} theme={theme} label={SORT_LABEL[sort]} selected={prefs.sort === sort} onPress={() => setPrefs({ sort })} />
        ))}
        {caches.available || prefs.cacheSort !== null ? (
          <CacheSortChip theme={theme} sort={prefs.cacheSort} onSort={(cacheSort) => setPrefs({ cacheSort })} />
        ) : null}
        {filtered ? action("Clear filters", "X", clear) : null}
      </View>
      {projects.length > 1 || prefs.project !== null ? (
        <View style={filterRow}>
          <Chip theme={theme} label="All projects" count={within.project.length} selected={prefs.project === null} onPress={() => setPrefs({ project: null })} />
          {projects.map((name) => (
            <Chip
              key={name}
              theme={theme}
              label={name}
              count={within.project.filter((pin) => pin.project === name).length}
              dotColor={projectColor(name)}
              tint={projectColor(name)}
              selected={prefs.project === name}
              onPress={() => setPrefs({ project: name })}
            />
          ))}
        </View>
      ) : null}
    </>
  );
  const empty =
    items.length > 0
      ? "No pinned sessions match these filters."
      : status === "failed"
      ? "The pins on this device could not be read."
      : status === "loading" || (keys.length > 0 && loading)
        ? "Loading pinned sessions…"
        : keys.length > 0
          ? "None of the pinned sessions can be shown now."
          : "No pinned sessions yet. Use the pin on a card in the grid, a row in the timeline or a character in the lobby.";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 2, gap: 8 }}>
        <View style={filterRow}>
          <Icon name="Pin" size={14} color={colors.accent} />
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
            Pinboard
            <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{filtered ? `  ${shown.length} of ${items.length}` : `  ${items.length}`}</Text>
          </Text>
          <View style={[filterRow, { marginLeft: "auto", flexShrink: 1 }]}>
            <DashboardChip theme={theme} onPress={onShowDashboard} />
            {action("Projects", "Folder", onShowProjects)}
            {action("Timeline", "CalendarClock", onShowTimeline)}
            {action("Show Grid", "LayoutGrid", onShowGrid)}
          </View>
        </View>
        {items.length > 0 ? filterBar : null}
        {keys.length > 0 ? <SessionNotices theme={theme} sessions={sessions} host={null} /> : null}
        {unreachable.map(({ serverId, label }) => (
          <Text key={serverId} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {`${label} is not connected. Its pinned sessions not shown here: ${missing.get(serverId)}.`}
          </Text>
        ))}
      </View>
      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {shown.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, padding: 24, textAlign: "center" }}>{empty}</Text>
        ) : width > 0 ? (
          <FlatList
            data={cardRows}
            keyExtractor={(row: Row) => row.key}
            contentContainerStyle={{ padding: 6 }}
            keyboardShouldPersistTaps="handled"
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            extraData={{ theme, live, caches, density, now, visibleKeys, appActive, columns, hosts, stallMinutes }}
            renderItem={({ item: row }: { item: Row }) => (
              <View style={{ flexDirection: "row" }}>
                {row.items.map((item) => {
                  const active = appActive && visibleKeys.has(item.key);
                  return (
                    <View key={item.key} style={{ width: `${100 / columns}%` }}>
                      {item.kind === "agent" ? (
                        <AgentTile
                          agent={item.ref} theme={theme} density={density} active={active} now={now} live={live} caches={caches.live}
                          stallMinutes={stallMinutes} onReview={setReviewing} pluginHostId={host.id}
                          hostLabel={hostLabel(item.ref.hostId)} navigation={navigation}
                        />
                      ) : item.kind === "terminal" ? (
                        <TerminalTile
                          terminal={item.ref} theme={theme} density={density} active={active}
                          hostLabel={hostLabel(item.ref.hostId)} navigation={navigation}
                        />
                      ) : (
                        <StoredTile row={item.row} theme={theme} density={density} hostLabel={hostLabel(item.row.hostId)} navigation={navigation} />
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          />
        ) : null}
      </View>
      {reviewing ? (
        <AnswerDialog key={reviewing.pending.id} {...reviewing} live={live} theme={theme} onClose={() => setReviewing(null)} />
      ) : null}
    </View>
  );
}

/** Title, project and status of the pinned terminals, by pin key. */
function useTerminalFacts(hostIds: readonly string[], pinned: ReadonlySet<string>) {
  const attention = useTerminalAttention(hostIds);
  const screenStates = useScreenStates();
  const workspaces = useWorkspaces({ hosts: hostIds, groupBy: workspaceProject });
  // Queries return refs without fields, so the groups carry them.
  const isPinned = (terminal: PluginTerminalSnapshot) => pinned.has(terminalPinKey(terminal.hostId, terminal.ref.id));
  const titles = useTerminals({ hosts: hostIds, where: isPinned, groupBy: (terminal) => ({ key: terminal.ref.key, title: terminal.title }) });
  const byWorkspace = useTerminals({ hosts: hostIds, where: isPinned, groupBy: (terminal) => terminal.workspace.key });

  const projectOf = new Map(workspaces.flatMap((group) => group.items.map((ref) => [ref.key, group.title ?? ""] as const)));
  const workspaceOf = new Map(byWorkspace.flatMap((group) => group.items.map((ref) => [ref.key, group.key] as const)));
  return new Map(
    titles.flatMap((group) =>
      group.items.map((ref) => {
        // The same rule as the grid: the hook's status, else the card's last screen reading.
        const state: SessionState | null = terminalHookStatus(attention, ref.hostId, ref.id) ?? screenStates.get(ref.key) ?? null;
        const project = projectOf.get(workspaceOf.get(ref.key) ?? "") ?? null;
        return [terminalPinKey(ref.hostId, ref.id), { title: group.title ?? "", project, state }] as const;
      }),
    ),
  );
}

/** A pinned session without a live card: archived, or on a host that is not connected. */
function StoredTile({ row, theme, density, hostLabel, navigation }: {
  row: SessionRow;
  hostLabel: string | null;
} & Pick<PinboardViewProps, "theme" | "density" | "navigation">) {
  const color = stateColor(theme, row.state);
  const brand = providerColor(theme, row.provider);
  const title = row.title || "Untitled session";
  const simple = density === "simple";
  return (
    <TileFrame
      theme={theme}
      density={density}
      kindIcon="MessageCircle"
      breadcrumb={simple ? null : { project: row.project, workspace: row.workspace ?? row.branch ?? "No workspace", color: projectColor(row.project) }}
      hostLabel={hostLabel}
      actions={<PinButton theme={theme} pinKey={row.key} title={title} />}
      statusIcon={<StatusRing color={color} filled={false} />}
      status={{ text: STATE_LABEL[row.state], color }}
      title={title}
      pills={simple ? [] : [{ key: "model", text: row.model ? modelLabel(row.model) : row.provider, tint: brand, leading: <ProviderIcon provider={row.provider} hostId={row.hostId} size={12} color={brand} /> }]}
      banner={null}
      meta={simple ? [] : [{ key: "at", icon: "Clock", text: new Date(row.at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) }]}
      body={[]}
      mono={false}
      highlight={null}
      accessibilityLabel={`Open session ${title}, ${STATE_LABEL[row.state]}`}
      onPress={navigation ? () => navigation.openAgent({ agentId: row.agentId, serverId: row.hostId }) : undefined}
    />
  );
}
