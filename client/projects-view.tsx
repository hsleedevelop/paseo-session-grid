import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { FlatList, Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Chip } from "./chip";
import { clockTime, matchesQuery } from "./filters";
import { projectColor, withAlpha } from "./palette";
import { SessionNotices, STATE_LABEL, stateColor } from "./session-parts";
import type { TimelineTarget } from "./timeline-screen";
import { CARD_STATES, dayKey, isOldProject, projectCards, workspaceLabel, type ProjectCard } from "./timeline-model";
import { useLiveSessions } from "./use-live-sessions";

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

interface ProjectsViewProps extends Pick<PluginScreenProps, "theme" | "layout"> {
  /** The grid's host choice, which both views share. */
  host: string | null;
  onHost: (hostId: string | null) => void;
  onOpen: (target: TimelineTarget) => void;
  onShowGrid: () => void;
  onShowTimeline: () => void;
}

/** One card per project on every host, from the same sessions as the timeline. */
export function ProjectsView({ theme, layout, host: chosenHost, onHost, onOpen, onShowGrid, onShowTimeline }: ProjectsViewProps) {
  const { colors } = theme;
  const sessions = useLiveSessions();
  const { hosts, hostIds, onlineHostIds, rows, loading, errors, refresh } = sessions;
  const [query, setQuery] = useState("");
  const [showOlder, setShowOlder] = useState(false);
  const [width, setWidth] = useState(0);
  const today = dayKey(Date.now());
  const host = chosenHost !== null && hostIds.includes(chosenHost) ? chosenHost : null;
  const hostLabel = (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId;

  // Background sessions are hidden in the timeline a card opens, so they are not counted here.
  const foreground = useMemo(() => rows.filter((row) => !row.background), [rows]);
  const { cards, projectCounts, total } = useMemo(() => {
    const names = new Map<string, Set<string>>();
    for (const row of foreground) names.set(row.hostId, (names.get(row.hostId) ?? new Set()).add(row.project));
    return {
      cards: projectCards(host === null ? foreground : foreground.filter((row) => row.hostId === host)),
      projectCounts: new Map([...names].map(([hostId, projects]) => [hostId, projects.size])),
      total: new Set(foreground.map((row) => row.project)).size,
    };
  }, [foreground, host]);

  const trimmed = query.trim();
  // The search picks cards; a card's numbers stay those of the whole project.
  const found = useMemo(() => {
    if (trimmed === "") return cards;
    const names = new Set(
      foreground
        .filter((row) => (host === null || row.hostId === host) && matchesQuery(trimmed, [row.project, row.title, row.workspace, row.branch]))
        .map((row) => row.project),
    );
    return cards.filter((card) => names.has(card.name));
  }, [cards, foreground, host, trimmed]);

  const columns = layout.compact ? 1 : Math.max(1, Math.floor((width - GAP) / (CARD_MIN_WIDTH + GAP)));
  const items = useMemo((): Row[] => {
    if (trimmed !== "") return chunk(found, columns);
    const older = found.filter((card) => isOldProject(card, today));
    return [
      ...chunk(found.filter((card) => !isOldProject(card, today)), columns),
      ...(older.length ? [{ type: "older" as const, key: "older", count: older.length }] : []),
      ...(showOlder ? chunk(older, columns) : []),
    ];
  }, [found, columns, trimmed, today, showOlder]);

  const action = (label: string, icon: string, onPress: () => void) => (
    <Chip theme={theme} label={label} leading={<Icon name={icon} size={13} color={colors.accent} />} selected={false} onPress={onPress} />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, gap: 8 }}>
        <View style={filterRow}>
          <Chip theme={theme} label="All" count={total} selected={host === null} onPress={() => onHost(null)} />
          {hosts.map(({ serverId, label, status }) => (
            <Chip
              key={serverId}
              theme={theme}
              label={status === "online" ? label : `${label} (${status})`}
              count={projectCounts.get(serverId)}
              dotColor={status !== "online" || errors.has(serverId) ? colors.statusDanger : colors.statusSuccess}
              selected={host === serverId}
              disabled={status !== "online" && !projectCounts.has(serverId) && host !== serverId}
              onPress={() => onHost(serverId)}
            />
          ))}
          <View style={[filterRow, { marginLeft: "auto" }]}>
            {action(loading ? "Loading…" : "Refresh", "RefreshCw", refresh)}
            {action("Timeline", "CalendarClock", onShowTimeline)}
            {action("Show Grid", "LayoutGrid", onShowGrid)}
          </View>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search projects, titles, workspaces, branches…"
          placeholderTextColor={colors.foregroundMuted}
          accessibilityLabel="Search projects"
          autoCorrect={false}
          autoCapitalize="none"
          style={{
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
        <SessionNotices theme={theme} sessions={sessions} host={host} />
      </View>
      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {items.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: 12, padding: 24, textAlign: "center" }}>
            {loading ? "Loading projects…" : trimmed ? `No projects match "${trimmed}".` : onlineHostIds.length ? "No projects with sessions yet." : "No host is connected."}
          </Text>
        ) : width > 0 ? (
          <FlatList
            data={items}
            keyExtractor={(item: Row) => item.key}
            contentContainerStyle={{ paddingHorizontal: GAP / 2, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
            extraData={{ theme, columns, host, hosts, today, showOlder }}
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

function ProjectTile(props: { theme: PluginTheme; card: ProjectCard; today: string; hosts: string | null; onOpen: () => void }) {
  const { theme, card, today, hosts, onOpen } = props;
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
        borderRadius: 10,
        borderWidth: 1,
        borderColor: urgent ? withAlpha(urgent.tone, 0.6) : colors.border,
        backgroundColor: state.pressed || (state as { hovered?: boolean }).hovered ? colors.surface2 : colors.surface1,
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
  );
}
