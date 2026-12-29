import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList, Icon, ProviderIcon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { TIMELINE_PREFERENCES } from "../shared/preferences";
import { splitByCache, type CacheLeft } from "./cache-model";
import { Chip } from "./chip";
import { DashboardChip } from "./dashboard-view";
import { clockTime, matchesQuery, SESSION_LABEL } from "./filters";
import { projectColor, withAlpha } from "./palette";
import { CacheLabel, CacheSortChip, PERIOD_LABEL, PERIODS, SessionNotices, STATE_LABEL, stateColor } from "./session-parts";
import { PinButton } from "./pins";
import { StatusRing } from "./tile";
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
  workspaceLabel,
  type Facet,
  type Period,
  type SessionRow,
  type StateFilter,
  type TimelineItem,
} from "./timeline-model";
import { useAppActive } from "./use-app-active";
import { useCacheTimes } from "./use-cache-times";
import { useDevicePreferences } from "./use-device-preferences";
import { useLiveSessions } from "./use-live-sessions";

type Preferences = z.infer<typeof TIMELINE_PREFERENCES.schema>;
const NO_FILTERS = {
  host: null,
  project: null,
  provider: null,
  state: null,
  session: null,
  showBackground: false,
  period: null,
};
const DEFAULTS: Preferences = { ...NO_FILTERS, cacheSort: null };

const STATES: readonly StateFilter[] = ["attention", "open", "archived"];
const STATE_FILTER_LABEL: Record<StateFilter, string> = { attention: "Needs attention", open: "Not archived", archived: "Archived" };
/** Projects shown before "more". */
const TOP_PROJECTS = 8;
const SIDE_WIDTH = 290;
/** Narrower screens put the calendar behind a button, so the list keeps its width. */
const MIN_SPLIT_WIDTH = 760;
const TIME_WIDTH = 44;

const filterRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

function dayTitle(day: string, today: string): string {
  const date = dayDate(day).toLocaleDateString(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });
  return day === today ? `Today, ${date}` : day === shiftDay(today, -1) ? `Yesterday, ${date}` : date;
}

/** A project to open the timeline on, in place of the filters it had last. */
export interface TimelineTarget {
  project: string;
  host: string | null;
}

interface TimelineViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation"> {
  target: TimelineTarget | null;
  onShowDashboard: () => void;
  onShowGrid: () => void;
  onShowProjects: () => void;
  onShowPinboard: () => void;
}

/** Every session on every host, archived ones included, by the time it was last prompted. */
export function TimelineView({ theme, layout, navigation, target, onShowDashboard, onShowGrid, onShowProjects, onShowPinboard }: TimelineViewProps) {
  const { colors } = theme;
  const sessions = useLiveSessions();
  const { hosts, hostIds, onlineHostIds, rows, loading, errors, refresh } = sessions;
  const [prefs, setPrefs] = useDevicePreferences(TIMELINE_PREFERENCES, DEFAULTS);
  // Every filter is set, or one kept from before could hide sessions the project card counted.
  useEffect(() => {
    if (target) setPrefs({ ...NO_FILTERS, ...target });
  }, [target, setPrefs]);
  const caches = useCacheTimes(useAppActive());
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
  const { visible, counts, projectNames } = useMemo(() => {
    const within = (except?: Facet) => filterRows(found, filters, today, except);
    const inProjects = within("project");
    return {
      visible: within(),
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

  const items = useMemo(() => {
    const { cached, rest } = splitByCache(visible, prefs.cacheSort, (row) => caches.live.get(row.agentId));
    return timelineItems(rest, cached);
  }, [visible, prefs.cacheSort, caches]);
  const shown = visible.length;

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
    setPrefs(NO_FILTERS);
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
        <View style={[filterRow, { marginLeft: "auto", flexShrink: 1 }]}>
          {action(loading ? "Loading…" : "Refresh", "RefreshCw", refresh)}
          <DashboardChip theme={theme} onPress={onShowDashboard} />
          {action("Pinboard", "Pin", onShowPinboard)}
          {action("Projects", "Folder", onShowProjects)}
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
          {`${shown} ${shown === 1 ? "session" : "sessions"}${day ? ` on ${dayTitle(day, today)}` : ""}${prefs.cacheSort === null ? ", by last prompt" : ""}`}
        </Text>
        {caches.available || prefs.cacheSort !== null ? (
          <CacheSortChip theme={theme} sort={prefs.cacheSort} onSort={(cacheSort) => setPrefs({ cacheSort })} />
        ) : null}
        {filtered ? action("Clear filters", "X", clear) : null}
      </View>
      <SessionNotices theme={theme} sessions={sessions} host={host} />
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
        extraData={{ theme, caches, multiHost, today, hosts }}
        renderItem={({ item }: { item: TimelineItem }) =>
          item.type !== "session" ? (
            <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 13, fontWeight: "600", paddingTop: 14, paddingBottom: 4 }}>
              {item.type === "day" ? dayTitle(item.day, today) : "Live prompt cache"}
              <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${item.count}`}</Text>
            </Text>
          ) : (
            <TimelineRow
              theme={theme}
              row={item.row}
              last={item.last}
              cache={caches.live.get(item.row.agentId)}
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

/** One session on the rail: its time, a dot in its status color that moves while it runs or waits, and what it was about. */
function TimelineRow(props: { theme: PluginTheme; row: SessionRow; last: boolean; cache: CacheLeft | undefined; hostLabel: string | null; onOpen?: () => void }) {
  const { theme, row, last, cache, hostLabel, onOpen } = props;
  const { colors } = theme;
  const color = projectColor(row.project);
  const tone = stateColor(theme, row.state);
  const archived = row.state === "archived";
  const motion = row.state === "running" ? "spin" : row.state === "waiting" ? "pulse" : null;
  const startedDay = dayKey(row.createdAt);
  const workspace = workspaceLabel(row);
  const title = row.title || "Untitled session";
  const details = [
    hostLabel,
    row.background ? "background" : null,
    startedDay === dayKey(row.at) ? null : `started ${dayDate(startedDay).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
  ].filter(Boolean);
  return (
    // The pin is next to the row, not in it: a button inside a button is invalid HTML on web. It leads
    // the row because the far right is a long way from the title on a wide window.
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <PinButton theme={theme} pinKey={row.key} title={title} quiet />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${clockTime(row.at)}, ${title}, ${row.project}, ${workspace ? `${workspace}, ` : ""}${STATE_LABEL[row.state]}${cache ? `, prompt cache ${cache.text}` : ""}`}
        accessibilityHint="Opens this session"
        disabled={!onOpen}
        onPress={onOpen}
        // RN Web adds `hovered` to the press state; native platforms leave it out.
        style={(state) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          borderRadius: 8,
          backgroundColor: state.pressed || (state as { hovered?: boolean }).hovered ? colors.surface1 : "transparent",
        })}
      >
        <Text style={{ width: TIME_WIDTH, paddingTop: 8, color: colors.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>{clockTime(row.at)}</Text>
        <View style={{ width: 18, alignItems: "center" }}>
          <View style={{ position: "absolute", top: 0, bottom: last ? undefined : 0, height: last ? 16 : undefined, width: 1, backgroundColor: colors.border }} />
          {motion ? (
            // The ring is see-through, so the background keeps the rail out of it.
            <View style={{ marginTop: 9, borderRadius: 7, backgroundColor: colors.surface0 }}>
              <StatusRing color={tone} filled={row.state === "running"} motion={motion} />
            </View>
          ) : (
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
          )}
        </View>
        <View style={{ flex: 1, paddingVertical: 7, paddingHorizontal: 8, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ProviderIcon provider={row.provider} size={13} color={colors.foregroundMuted} />
            {/* Shrinks but does not grow, so the state stays next to the title and a long title cannot push it out. */}
            <Text style={{ flexShrink: 1, minWidth: 0, color: archived ? colors.foregroundMuted : colors.foreground, fontSize: 13 }} numberOfLines={1}>
              {title}
            </Text>
            {row.state === "open" ? null : (
              <Text style={{ flexShrink: 0, color: tone, fontSize: 11, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, overflow: "hidden", backgroundColor: withAlpha(tone, 0.14) }}>
                {STATE_LABEL[row.state]}
              </Text>
            )}
            {cache ? <CacheLabel theme={theme} cache={cache} /> : null}
          </View>
          <Text style={{ color: archived ? colors.foregroundMuted : withAlpha(colors.foreground, 0.75), fontSize: 11 }} numberOfLines={1}>
            <Text style={{ color }}>{row.project}</Text>
            {workspace ? `  ›  ${workspace}` : ""}
            {details.length ? `  ·  ${details.join("  ·  ")}` : ""}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}
