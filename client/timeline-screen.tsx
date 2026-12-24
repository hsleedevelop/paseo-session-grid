import type { PluginTheme } from "@getpaseo/plugin";
import { useAgents, useHosts, type PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList, Icon, ProviderIcon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { TIMELINE_PREFERENCES } from "../shared/preferences";
import { Chip } from "./chip";
import { agentStatusFilter, clockTime, matchesQuery, SESSION_LABEL } from "./filters";
import { projectColor, statusColor, withAlpha } from "./palette";
import { TimelineCalendar } from "./timeline-calendar";
import {
  countBy,
  dayDate,
  dayKey,
  filterRows,
  inState,
  namesByLatest,
  shiftDay,
  timelineItems,
  withLiveStates,
  type Facet,
  type Period,
  type SessionRow,
  type SessionState,
  type StateFilter,
  type TimelineItem,
} from "./timeline-model";
import { useAllSessions } from "./use-all-sessions";
import { useAppActive } from "./use-app-active";
import { useDevicePreferences } from "./use-device-preferences";
import { liveKey, useHostAgents } from "./use-host-agents";

type Preferences = z.infer<typeof TIMELINE_PREFERENCES.schema>;
const DEFAULTS: Preferences = {
  host: null,
  project: null,
  provider: null,
  state: null,
  session: null,
  showBackground: false,
  period: null,
};

const STATES: readonly StateFilter[] = ["attention", "open", "archived"];
const STATE_FILTER_LABEL: Record<StateFilter, string> = { attention: "Needs attention", open: "Not archived", archived: "Archived" };
const STATE_LABEL: Record<SessionState, string> = {
  waiting: "Waiting",
  error: "Error",
  running: "Running",
  finished: "Unread",
  open: "Open",
  archived: "Archived",
};
const PERIODS: readonly Period[] = ["today", "7d", "30d"];
const PERIOD_LABEL: Record<Period, string> = { today: "Today", "7d": "7 days", "30d": "30 days" };
/** Projects shown before "more". */
const TOP_PROJECTS = 8;
const SIDE_WIDTH = 290;
/** Narrower screens put the calendar behind a button, so the list keeps its width. */
const MIN_SPLIT_WIDTH = 760;
const TIME_WIDTH = 44;
const REREAD_DELAY_MS = 800;

const filterRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

function stateColor(theme: PluginTheme, state: SessionState): string {
  return statusColor(theme, state === "open" ? "idle" : state === "archived" ? "closed" : state);
}

function dayTitle(day: string, today: string): string {
  const date = dayDate(day).toLocaleDateString(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });
  return day === today ? `Today, ${date}` : day === shiftDay(today, -1) ? `Yesterday, ${date}` : date;
}

/** Every session on every host, archived ones included, by the time it was last prompted. */
export function TimelineView({ theme, layout, navigation, onShowGrid }: Pick<PluginScreenProps, "theme" | "layout" | "navigation"> & { onShowGrid: () => void }) {
  const { colors } = theme;
  const hosts = useHosts();
  const onlineHostIds = useMemo(() => hosts.filter((h) => h.status === "online").map((h) => h.serverId), [hosts]);
  const hostIds = useMemo(() => hosts.map((h) => h.serverId), [hosts]);
  const appActive = useAppActive();
  const { rows: listed, loading, errors, truncated, refresh } = useAllSessions(hostIds, onlineHostIds, appActive);
  const live = useHostAgents(onlineHostIds, appActive);
  const statusGroups = useAgents({ hosts: onlineHostIds, groupBy: (agent) => agentStatusFilter(agent, live) });
  /** Changes when a session starts, stops, needs something, appears or is archived, not on every output. */
  const statusKey = statusGroups
    .map((group) => `${group.key}:${group.items.map((ref) => ref.key).sort().join(",")}`)
    .sort()
    .join("|");
  const rows = useMemo(
    () => withLiveStates(listed, new Map(statusGroups.flatMap((group) => group.items.map((ref) => [liveKey(ref.hostId, ref.id), group.key] as const)))),
    // `statusGroups` is read through statusKey, so an unchanged grouping keeps the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listed, statusKey],
  );
  const readFor = useRef(statusKey);
  useEffect(() => {
    if (!appActive || readFor.current === statusKey) return;
    const timer = setTimeout(() => {
      readFor.current = statusKey;
      refresh();
    }, REREAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [statusKey, appActive, refresh]);
  const [prefs, setPrefs] = useDevicePreferences(TIMELINE_PREFERENCES, DEFAULTS);
  const today = dayKey(Date.now());
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [query, setQuery] = useState("");
  const [allProjects, setAllProjects] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [width, setWidth] = useState(0);
  const stacked = layout.compact || (width > 0 && width < MIN_SPLIT_WIDTH);

  const hostLabel = (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId;
  // An offline host keeps its last list, so it stays chosen; one that was removed falls back to all.
  const host = prefs.host !== null && hostIds.includes(prefs.host) ? prefs.host : null;
  const filters = { ...prefs, host, day };

  const trimmed = query.trim();
  const found = useMemo(
    () =>
      trimmed === ""
        ? rows
        : rows.filter((row) =>
            matchesQuery(trimmed, [row.title, row.project, row.workspace, row.branch, row.provider, row.model, hostLabel(row.hostId), ...row.labels]),
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, trimmed, hosts],
  );
  const { items, shown, counts, projectNames } = useMemo(() => {
    const within = (except?: Facet) => filterRows(found, filters, today, except);
    const visible = within();
    const inProjects = within("project");
    return {
      shown: visible.length,
      items: timelineItems(visible),
      projectNames: namesByLatest(inProjects, (row) => row.project),
      counts: {
        host: countBy(within("host"), (row) => row.hostId),
        project: countBy(inProjects, (row) => row.project),
        provider: countBy(within("provider"), (row) => row.provider),
        session: countBy(within("session"), (row) => (row.sub ? "sub" : "main")),
        state: within("state"),
        background: within("background").filter((row) => row.background).length,
        day: countBy(within("date"), (row) => dayKey(row.at)),
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, prefs, host, day, today]);

  const sum = (map: ReadonlyMap<string, number>) => [...map.values()].reduce((total, count) => total + count, 0);
  /** The chosen one stays even when nothing matches it, so it can be cleared. */
  const withChosen = (names: string[], chosen: string | null) => (chosen !== null && !names.includes(chosen) ? [...names, chosen] : names);
  const bySize = [...counts.provider].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
  const providers = withChosen(bySize, prefs.provider);
  const projects = withChosen(projectNames, prefs.project);
  const topProjects = projects.filter((name, index) => allProjects || index < TOP_PROJECTS || name === prefs.project);
  const filtered =
    trimmed !== "" || day !== null || host !== null || prefs.showBackground ||
    [prefs.project, prefs.provider, prefs.state, prefs.session, prefs.period].some((value) => value !== null);
  const setPeriod = (period: Period | null) => {
    setDay(null);
    setMonth(today.slice(0, 7));
    setPrefs({ period });
  };
  const clear = () => {
    setPeriod(null);
    setPrefs(DEFAULTS);
    setQuery("");
  };

  const divider = <View style={{ width: 1, height: 18, backgroundColor: colors.border, marginHorizontal: 2 }} />;
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const action = (label: string, icon: string, onPress: () => void, selected = false) => (
    <Chip
      theme={theme}
      label={label}
      leading={<Icon name={icon} size={13} color={selected ? colors.accentForeground : colors.accent} />}
      selected={selected}
      onPress={onPress}
    />
  );

  const calendar = (
    <TimelineCalendar
      theme={theme}
      month={month}
      today={today}
      selected={day}
      counts={counts.day}
      onMonth={setMonth}
      onSelect={(next) => {
        setDay(next);
        if (stacked) setCalendarOpen(false);
      }}
    />
  );
  const projectChip = (name: string) => (
    <Chip
      key={name}
      theme={theme}
      label={name}
      count={counts.project.get(name) ?? 0}
      dotColor={projectColor(name)}
      tint={projectColor(name)}
      selected={prefs.project === name}
      onPress={() => setPrefs({ project: prefs.project === name ? null : name })}
    />
  );
  const projectChips = (
    <View style={filterRow}>
      <Chip theme={theme} label="All projects" selected={prefs.project === null} onPress={() => setPrefs({ project: null })} />
      {topProjects.map(projectChip)}
      {projects.length > TOP_PROJECTS ? (
        <Chip
          theme={theme}
          label={allProjects ? "Show fewer" : `${projects.length - topProjects.length} more`}
          selected={false}
          onPress={() => setAllProjects(!allProjects)}
        />
      ) : null}
    </View>
  );

  const header = (
    <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, gap: 8 }}>
      <View style={filterRow}>
        <Chip theme={theme} label="All" count={sum(counts.host)} selected={host === null} onPress={() => setPrefs({ host: null })} />
        {hosts.map(({ serverId, label, status }) => (
          <Chip
            key={serverId}
            theme={theme}
            label={status === "online" ? label : `${label} (${status})`}
            count={status === "online" || counts.host.has(serverId) ? (counts.host.get(serverId) ?? 0) : undefined}
            dotColor={status !== "online" || errors.has(serverId) ? colors.statusDanger : colors.statusSuccess}
            selected={host === serverId}
            disabled={status !== "online" && !counts.host.has(serverId) && host !== serverId}
            onPress={() => setPrefs({ host: serverId })}
          />
        ))}
        <View style={[filterRow, { marginLeft: "auto" }]}>
          {action(loading ? "Loading…" : "Refresh", "RefreshCw", refresh)}
          {action("Show Grid", "LayoutGrid", onShowGrid)}
        </View>
      </View>
      <View style={filterRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search titles, projects, branches, models…"
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel="Search all sessions"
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
        <Chip theme={theme} label="Any time" selected={day === null && prefs.period === null} onPress={() => setPeriod(null)} />
        {PERIODS.map((period) => (
          <Chip
            key={period}
            theme={theme}
            label={PERIOD_LABEL[period]}
            selected={day === null && prefs.period === period}
            onPress={() => setPeriod(period)}
          />
        ))}
        {stacked ? action("Calendar and projects", "CalendarDays", () => setCalendarOpen(!calendarOpen), calendarOpen) : null}
        {stacked && !calendarOpen && prefs.project !== null ? projectChip(prefs.project) : null}
      </View>
      <View style={filterRow}>
        <Chip theme={theme} label="All" count={counts.state.length} selected={prefs.state === null} onPress={() => setPrefs({ state: null })} />
        {STATES.map((state) => (
          <Chip
            key={state}
            theme={theme}
            label={STATE_FILTER_LABEL[state]}
            count={counts.state.filter((row) => inState(row, state)).length}
            tint={state === "attention" ? colors.statusWarning : undefined}
            dotColor={state === "attention" ? colors.statusWarning : undefined}
            selected={prefs.state === state}
            onPress={() => setPrefs({ state })}
          />
        ))}
        {divider}
        {(["main", "sub"] as const).map((session) => (
          <Chip
            key={session}
            theme={theme}
            label={SESSION_LABEL[session]}
            count={counts.session.get(session) ?? 0}
            selected={prefs.session === session}
            onPress={() => setPrefs({ session: prefs.session === session ? null : session })}
          />
        ))}
        <Chip
          theme={theme}
          label="Background"
          count={counts.background}
          selected={prefs.showBackground}
          onPress={() => setPrefs({ showBackground: !prefs.showBackground })}
        />
        {providers.length > 1 ? divider : null}
        {providers.length > 1
          ? providers.map((name) => (
              <Chip
                key={name}
                theme={theme}
                label={name}
                count={counts.provider.get(name) ?? 0}
                leading={<ProviderIcon provider={name} size={12} color={prefs.provider === name ? colors.accentForeground : colors.foreground} />}
                selected={prefs.provider === name}
                onPress={() => setPrefs({ provider: prefs.provider === name ? null : name })}
              />
            ))
          : null}
      </View>
      {stacked && calendarOpen ? calendar : null}
      {stacked && calendarOpen ? projectChips : null}
      <View style={filterRow}>
        <Text style={muted}>
          {`${shown} ${shown === 1 ? "session" : "sessions"}${day ? ` on ${dayTitle(day, today)}` : ""}, by last prompt`}
        </Text>
        {filtered ? action("Clear filters", "X", clear) : null}
      </View>
      {hosts
        .filter(({ serverId, status }) => status !== "online" && (host === null || host === serverId) && listed.some((row) => row.hostId === serverId))
        .map(({ serverId, label }) => (
          <Text key={serverId} style={muted}>{`${label} is not connected. Showing its last list.`}</Text>
        ))}
      {[...errors].map(([hostId, message]) => (
        <Text key={hostId} style={{ color: colors.statusDanger, fontSize: 12 }}>
          {`${hostLabel(hostId)} could not be read: ${message}. Its sessions may be missing or out of date.`}
        </Text>
      ))}
      {truncated.map((hostId) => (
        <Text key={hostId} style={{ color: colors.statusWarning, fontSize: 12 }}>
          {`${hostLabel(hostId)} has more sessions than this screen reads. The oldest are left out.`}
        </Text>
      ))}
    </View>
  );

  const multiHost = host === null && hosts.length > 1;
  const list =
    items.length === 0 ? (
      <Text style={[muted, { padding: 24, textAlign: "center" }]}>
        {loading ? "Loading sessions…" : filtered ? "No sessions match these filters." : onlineHostIds.length ? "No sessions yet." : "No host is connected."}
      </Text>
    ) : (
      <FlatList
        data={items}
        keyExtractor={(item: TimelineItem) => item.key}
        // The default of 10 leaves a desktop window half empty at first.
        initialNumToRender={30}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        extraData={{ theme, multiHost, today, hosts }}
        renderItem={({ item }: { item: TimelineItem }) =>
          item.type === "day" ? (
            <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", paddingTop: 14, paddingBottom: 4 }}>
              {dayTitle(item.day, today)}
              <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${item.count}`}</Text>
            </Text>
          ) : (
            <TimelineRow
              theme={theme}
              row={item.row}
              last={item.last}
              hostLabel={multiHost ? hostLabel(item.row.hostId) : null}
              onOpen={navigation ? () => navigation.openAgent({ agentId: item.row.agentId, serverId: item.row.hostId }) : undefined}
            />
          )
        }
      />
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {header}
      {stacked ? (
        <View style={{ flex: 1 }}>{list}</View>
      ) : (
        <View style={{ flex: 1, flexDirection: "row", borderTopWidth: 1, borderColor: colors.border }}>
          <ScrollView style={{ width: SIDE_WIDTH, flexGrow: 0, flexShrink: 0, borderRightWidth: 1, borderColor: colors.border }} contentContainerStyle={{ padding: 12, gap: 14 }}>
            {calendar}
            {projectChips}
          </ScrollView>
          <View style={{ flex: 1 }}>{list}</View>
        </View>
      )}
    </View>
  );
}

/** One session on the rail: its time, a dot in its status color, and what it was about. */
function TimelineRow(props: { theme: PluginTheme; row: SessionRow; last: boolean; hostLabel: string | null; onOpen?: () => void }) {
  const { theme, row, last, hostLabel, onOpen } = props;
  const { colors } = theme;
  const color = projectColor(row.project);
  const tone = stateColor(theme, row.state);
  const archived = row.state === "archived";
  const startedDay = dayKey(row.createdAt);
  const place = row.branch ?? row.workspace;
  const title = row.title || "Untitled session";
  const details = [
    row.model ?? row.provider,
    hostLabel,
    row.sub ? "subagent" : null,
    row.background ? "background" : null,
    startedDay === dayKey(row.at) ? null : `started ${dayDate(startedDay).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
    // Last, because a long workspace name is cut off.
    place && place !== row.project && place !== title ? place : null,
  ].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${clockTime(row.at)}, ${title}, ${row.project}, ${STATE_LABEL[row.state]}`}
      accessibilityHint="Opens this session"
      disabled={!onOpen}
      onPress={onOpen}
      // RN Web adds `hovered` to the press state; native platforms leave it out.
      style={(state) => ({
        flexDirection: "row",
        borderRadius: 8,
        backgroundColor: state.pressed || (state as { hovered?: boolean }).hovered ? colors.surface1 : "transparent",
      })}
    >
      <Text style={{ width: TIME_WIDTH, paddingTop: 8, color: colors.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>{clockTime(row.at)}</Text>
      <View style={{ width: 18, alignItems: "center" }}>
        <View style={{ position: "absolute", top: 0, bottom: last ? undefined : 0, height: last ? 16 : undefined, width: 1, backgroundColor: colors.border }} />
        <View
          style={{
            marginTop: 11,
            width: 10,
            height: 10,
            borderRadius: 5,
            borderWidth: 2,
            borderColor: tone,
            backgroundColor: archived ? colors.surface0 : tone,
          }}
        />
      </View>
      <View style={{ flex: 1, paddingVertical: 7, paddingHorizontal: 8, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ProviderIcon provider={row.provider} size={13} color={colors.foregroundMuted} />
          <Text style={{ flex: 1, color: archived ? colors.foregroundMuted : colors.foreground, fontSize: 13 }} numberOfLines={1}>
            {title}
          </Text>
          {row.state === "open" ? null : (
            <Text style={{ color: tone, fontSize: 11, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, overflow: "hidden", backgroundColor: withAlpha(tone, 0.14) }}>
              {STATE_LABEL[row.state]}
            </Text>
          )}
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }} numberOfLines={1}>
          <Text style={{ color }}>{row.project}</Text>
          {details.length ? `  ·  ${details.join("  ·  ")}` : ""}
        </Text>
      </View>
    </Pressable>
  );
}
