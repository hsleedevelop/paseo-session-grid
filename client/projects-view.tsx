import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList, Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { PROJECTS_PREFERENCES } from "../shared/preferences";
import { Chip } from "./chip";
import { DashboardChip } from "./dashboard-view";
import { clockTime, matchesQuery } from "./filters";
import { useNotes } from "./note-source";
import { projectColor, withAlpha } from "./palette";
import { CreatePanoramaChip } from "./panorama-docs-view";
import { copyFinder, draftSession, hasDocuments, isNoted, projectFinder } from "./panorama-model";
import { useProjectCopies } from "./panorama-source";
import { PERIOD_LABEL, PERIODS, SessionNotices, STATE_LABEL, stateColor } from "./session-parts";
import type { TimelineTarget } from "./timeline-screen";
import {
  CARD_STATES,
  dayKey,
  filterProjects,
  inProjectState,
  isOldProject,
  projectCards,
  sortProjects,
  workspaceLabel,
  type ProjectCard,
  type ProjectSort,
  type ProjectState,
} from "./timeline-model";
import { useAppActive } from "./use-app-active";
import { useDevicePreferences } from "./use-device-preferences";
import { useLiveSessions } from "./use-live-sessions";

type Preferences = z.infer<typeof PROJECTS_PREFERENCES.schema>;
const DEFAULTS: Preferences = { state: null, period: null, sort: "attention" };

const STATES: readonly ProjectState[] = ["attention", "running", "open"];
const STATE_FILTER_LABEL: Record<ProjectState, string> = { attention: "Needs attention", running: "Running", open: "Not archived" };
const SORTS: readonly ProjectSort[] = ["attention", "recent", "name", "sessions"];
const SORT_LABEL: Record<ProjectSort, string> = { attention: "Attention first", recent: "Recent", name: "Name", sessions: "Most sessions" };

const CARD_MIN_WIDTH = 280;
const GAP = 12;
const filterRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

type Row = { type: "cards"; key: string; cards: ProjectCard[] } | { type: "older"; key: string; count: number };

function chunk(cards: readonly ProjectCard[], columns: number): Row[] {
  return Array.from({ length: Math.ceil(cards.length / columns) }, (_, index) => {
    const slice = cards.slice(index * columns, (index + 1) * columns);
    return { type: "cards", key: `r:${slice[0]!.name}`, cards: slice };
  });
}

function whenLabel(at: string, today: string): string {
  const day = dayKey(at);
  if (day === today) return clockTime(at);
  const year = day.slice(0, 4) === today.slice(0, 4) ? {} : ({ year: "numeric" } as const);
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...year });
}

interface ProjectsViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation"> {
  /** The grid's host choice, which both views share. */
  host: string | null;
  onHost: (hostId: string | null) => void;
  onOpen: (target: TimelineTarget) => void;
  onOpenPanorama: (project: string) => void;
  onShowDashboard: () => void;
  onShowGrid: () => void;
  onShowTimeline: () => void;
  onShowPinboard: () => void;
}

/** One card per project on every host, from the same sessions as the timeline. */
export function ProjectsView({ theme, layout, navigation, host: chosenHost, onHost, onOpen, onOpenPanorama, onShowDashboard, onShowGrid, onShowTimeline, onShowPinboard }: ProjectsViewProps) {
  const { colors } = theme;
  const sessions = useLiveSessions();
  const { hosts, hostIds, onlineHostIds, rows, loading, errors, refresh } = sessions;
  const [prefs, setPrefs] = useDevicePreferences(PROJECTS_PREFERENCES, DEFAULTS);
  const [query, setQuery] = useState("");
  const [showOlder, setShowOlder] = useState(false);
  const [width, setWidth] = useState(0);
  const today = dayKey(Date.now());
  const host = chosenHost !== null && hostIds.includes(chosenHost) ? chosenHost : null;
  const hostLabel = (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId;

  // Background sessions are hidden in the timeline a card opens, so they are not counted here.
  const foreground = useMemo(() => rows.filter((row) => !row.background), [rows]);
  const notes = useNotes();
  const { copies, hostIds: readHostIds } = useProjectCopies(useAppActive());
  /** Each project's folder, and whether its sessions or documents already give it a Panorama. */
  const panoramas = useMemo(() => {
    const belongsTo = projectFinder(rows, notes);
    const copyOf = copyFinder(copies, rows, notes.git);
    const noted = rows.filter((row) => isNoted(row, notes));
    return new Map([...new Set(rows.map((row) => row.project))].map((project) => {
      const copy = copyOf(project);
      return [project, { copy, opens: noted.some(belongsTo(project)) || (copy !== null && hasDocuments(copy.docs)) }] as const;
    }));
  }, [rows, notes, copies]);
  const panoramaChip = (project: string): ReactNode => {
    const { copy = null, opens = false } = panoramas.get(project) ?? {};
    if (opens) return action("Open Panorama", "Map", () => onOpenPanorama(project));
    return copy && navigation ? <CreatePanoramaChip theme={theme} navigation={navigation} copy={copy} drafting={draftSession(rows, copy)} hosts={hosts} readHostIds={readHostIds} /> : null;
  };
  const trimmed = query.trim();
  /** Each host's cards that match the search, and those of all hosts under null. */
  const searched = useMemo(() => {
    const cardsOf = (hostId: string | null) => {
      const own = hostId === null ? foreground : foreground.filter((row) => row.hostId === hostId);
      const cards = projectCards(own);
      if (trimmed === "") return cards;
      // The search picks cards; a card's numbers stay those of the whole project.
      const names = new Set(
        own.filter((row) => matchesQuery(trimmed, [row.project, row.title, row.workspace, row.branch])).map((row) => row.project),
      );
      return cards.filter((card) => names.has(card.name));
    };
    return new Map([null, ...new Set(foreground.map((row) => row.hostId))].map((hostId) => [hostId, cardsOf(hostId)] as const));
  }, [foreground, trimmed]);
  const listedHost = (hostId: string) => searched.has(hostId);
  const countOn = (hostId: string | null) => filterProjects(searched.get(hostId) ?? [], prefs, today).length;
  const inHost = searched.get(host) ?? [];
  const forState = filterProjects(inHost, prefs, today, "state");
  const found = useMemo(() => sortProjects(filterProjects(searched.get(host) ?? [], prefs, today), prefs.sort), [searched, host, prefs, today]);
  const narrowed = trimmed !== "" || prefs.state !== null || prefs.period !== null;
  const clear = () => {
    setQuery("");
    setPrefs({ state: null, period: null });
    onHost(null);
  };

  const columns = layout.compact ? 1 : Math.max(1, Math.floor((width - GAP) / (CARD_MIN_WIDTH + GAP)));
  const items = useMemo((): Row[] => {
    if (narrowed) return chunk(found, columns);
    const older = found.filter((card) => isOldProject(card, today));
    return [
      ...chunk(found.filter((card) => !isOldProject(card, today)), columns),
      ...(older.length ? [{ type: "older" as const, key: "older", count: older.length }] : []),
      ...(showOlder ? chunk(older, columns) : []),
    ];
  }, [found, columns, narrowed, today, showOlder]);

  const action = (label: string, icon: string, onPress: () => void) => (
    <Chip theme={theme} label={label} leading={<Icon name={icon} size={13} color={colors.accent} />} selected={false} onPress={onPress} />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, gap: 8 }}>
        <View style={filterRow}>
          <Chip theme={theme} label="All" count={countOn(null)} selected={host === null} onPress={() => onHost(null)} />
          {hosts.map(({ serverId, label, status }) => (
            <Chip
              key={serverId}
              theme={theme}
              label={status === "online" ? label : `${label} (${status})`}
              count={status === "online" || listedHost(serverId) ? countOn(serverId) : undefined}
              dotColor={status !== "online" || errors.has(serverId) ? colors.statusDanger : colors.statusSuccess}
              selected={host === serverId}
              disabled={status !== "online" && !listedHost(serverId) && host !== serverId}
              onPress={() => onHost(serverId)}
            />
          ))}
          <View style={[filterRow, { marginLeft: "auto", flexShrink: 1 }]}>
            {action(loading ? "Loading…" : "Refresh", "RefreshCw", refresh)}
            <DashboardChip theme={theme} onPress={onShowDashboard} />
            {action("Pinboard", "Pin", onShowPinboard)}
            {action("Timeline", "CalendarClock", onShowTimeline)}
            {action("Show Grid", "LayoutGrid", onShowGrid)}
          </View>
        </View>
        <View style={filterRow}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search projects, titles, workspaces, branches…"
            placeholderTextColor={colors.foregroundMuted}
            accessibilityLabel="Search projects"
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
          <Chip theme={theme} label="Any time" selected={prefs.period === null} onPress={() => setPrefs({ period: null })} />
          {PERIODS.map((period) => (
            <Chip key={period} theme={theme} label={PERIOD_LABEL[period]} selected={prefs.period === period} onPress={() => setPrefs({ period })} />
          ))}
        </View>
        <View style={filterRow}>
          <Chip theme={theme} label="All" count={forState.length} selected={prefs.state === null} onPress={() => setPrefs({ state: null })} />
          {STATES.map((state) => {
            const tint = state === "attention" ? colors.statusWarning : state === "running" ? stateColor(theme, "running") : undefined;
            return (
              <Chip
                key={state}
                theme={theme}
                label={STATE_FILTER_LABEL[state]}
                count={forState.filter((card) => inProjectState(card, state)).length}
                tint={tint}
                dotColor={tint}
                selected={prefs.state === state}
                onPress={() => setPrefs({ state })}
              />
            );
          })}
          <View style={{ width: 1, height: 18, backgroundColor: colors.border, marginHorizontal: 2 }} />
          <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>Sort</Text>
          {SORTS.map((sort) => (
            <Chip key={sort} theme={theme} label={SORT_LABEL[sort]} selected={prefs.sort === sort} onPress={() => setPrefs({ sort })} />
          ))}
          {narrowed || host !== null ? action("Clear filters", "X", clear) : null}
        </View>
        <SessionNotices theme={theme} sessions={sessions} host={host} />
      </View>
      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {items.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, padding: 24, textAlign: "center" }}>
            {loading ? "Loading projects…" : narrowed ? "No projects match these filters." : onlineHostIds.length ? "No projects with sessions yet." : "No host is connected."}
          </Text>
        ) : width > 0 ? (
          <FlatList
            data={items}
            keyExtractor={(item: Row) => item.key}
            contentContainerStyle={{ paddingHorizontal: GAP / 2, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            extraData={{ theme, columns, host, hosts, today, showOlder, panoramas, readHostIds }}
            renderItem={({ item }: { item: Row }) =>
              item.type === "older" ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showOlder }}
                  onPress={() => setShowOlder(!showOlder)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: GAP / 2, paddingTop: 16, paddingBottom: 8 }}
                >
                  <Icon name={showOlder ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
                  <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                    Older projects
                    <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${item.count}, no session in 30 days`}</Text>
                  </Text>
                </Pressable>
              ) : (
                <View style={{ flexDirection: "row" }}>
                  {item.cards.map((card) => (
                    // A fixed share per column keeps a short last row from stretching its cards.
                    <View key={card.name} style={{ width: `${100 / columns}%`, padding: GAP / 2 }}>
                      <ProjectTile
                        theme={theme}
                        card={card}
                        today={today}
                        hosts={host === null && hosts.length > 1 ? card.hostIds.map(hostLabel).join(", ") : null}
                        onOpen={() => onOpen({ project: card.name, host })}
                        panorama={panoramaChip(card.name)}
                      />
                    </View>
                  ))}
                </View>
              )
            }
          />
        ) : null}
      </View>
    </View>
  );
}

function ProjectTile(props: { theme: PluginTheme; card: ProjectCard; today: string; hosts: string | null; onOpen: () => void; panorama: ReactNode }) {
  const { theme, card, today, hosts, onOpen, panorama } = props;
  const { colors } = theme;
  const color = projectColor(card.name);
  const counts = CARD_STATES.flatMap((state) => {
    const count = card.counts.get(state);
    return count ? [{ state, text: `${STATE_LABEL[state]} ${count}`, tone: stateColor(theme, state) }] : [];
  });
  const urgent = counts.find(({ state }) => state === "waiting" || state === "error");
  const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;
  const size = [plural(card.sessions, "session"), card.workspaces ? plural(card.workspaces, "open workspace") : null].filter(Boolean).join("  ·  ");
  return (
    // The Panorama button is beside the card's own, as a button cannot hold another one.
    <View style={{ flex: 1, borderRadius: 10, borderWidth: 1, borderColor: urgent ? withAlpha(urgent.tone, 0.6) : colors.border, backgroundColor: colors.surface1, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[card.name, ...counts.map(({ text }) => text), size, hosts].filter(Boolean).join(", ")}
        accessibilityHint="Opens the timeline of this project"
        onPress={onOpen}
        // RN Web adds `hovered` to the press state; native platforms leave it out.
        style={(state) => ({
          flex: 1,
          gap: 8,
          padding: 12,
          backgroundColor: state.pressed || (state as { hovered?: boolean }).hovered ? colors.surface2 : undefined,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color }} />
          <Text style={{ flex: 1, color: colors.foreground, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>
            {card.name}
          </Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>{whenLabel(card.at, today)}</Text>
        </View>
        {counts.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {counts.map(({ state, text, tone }) => (
              <Text key={state} style={{ color: tone, fontSize: 11, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, overflow: "hidden", backgroundColor: withAlpha(tone, 0.14) }}>
                {text}
              </Text>
            ))}
          </View>
        ) : null}
        <View style={{ flexGrow: 1, gap: 4 }}>
          {card.recent.map((row) => (
            <View key={row.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: stateColor(theme, row.state) }} />
              <Text style={{ flex: 1, color: row.state === "archived" ? colors.foregroundMuted : withAlpha(colors.foreground, 0.75), fontSize: 12 }} numberOfLines={1}>
                {workspaceLabel(row) ?? (row.title || "Untitled session")}
              </Text>
            </View>
          ))}
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }} numberOfLines={1}>
          {[size, hosts].filter(Boolean).join("  ·  ")}
        </Text>
      </Pressable>
      {panorama ? <View style={{ flexDirection: "row", paddingHorizontal: 12, paddingTop: 2, paddingBottom: 12 }}>{panorama}</View> : null}
    </View>
  );
}
