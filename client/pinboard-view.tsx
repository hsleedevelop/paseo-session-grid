import { useAgents, useSettings, useTerminals, type AgentRef, type PluginScreenProps, type TerminalRef } from "@getpaseo/plugin/client";
import { FlatList, Icon, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Text, View, type ViewToken } from "react-native";
import { STALL_SETTINGS } from "../shared/stall";
import { AgentTile } from "./agent-tile";
import { AnswerDialog, type OpenRequest } from "./answer-actions";
import { Chip } from "./chip";
import type { Density } from "./filters";
import { projectColor, providerColor } from "./palette";
import { PinButton, usePins } from "./pins";
import { agentPinKey, pinItems, terminalPinKey, type PinItem } from "./pins-model";
import { SessionNotices, STATE_LABEL, stateColor } from "./session-parts";
import { TerminalTile } from "./terminal-tile";
import { StatusRing, TILE_MIN_WIDTH, TileFrame } from "./tile";
import type { SessionRow } from "./timeline-model";
import { modelLabel } from "./tool-detail";
import type { AgentLiveMap } from "./use-host-agents";
import { useLiveSessions } from "./use-live-sessions";
import { useNow } from "./use-now";

type Item = PinItem<AgentRef, TerminalRef>;
type Row = { key: string; items: Item[] };

const filterRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

interface PinboardViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation" | "host"> {
  density: Density;
  live: AgentLiveMap;
  appActive: boolean;
  onShowGrid: () => void;
  onShowProjects: () => void;
  onShowTimeline: () => void;
}

/** The pinned sessions of every host as the grid's cards, latest pin first, whatever the filters are. */
export function PinboardView({
  theme, layout, navigation, host, density, live, appActive, onShowGrid, onShowProjects, onShowTimeline,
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
  const columns = layout.compact ? 1 : Math.max(1, Math.floor((width - 12) / (TILE_MIN_WIDTH + 12)));
  const cardRows: Row[] = Array.from({ length: Math.ceil(items.length / columns) }, (_, index) => {
    const slice = items.slice(index * columns, (index + 1) * columns);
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
  const empty =
    status === "failed"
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
            <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${items.length}`}</Text>
          </Text>
          <View style={[filterRow, { marginLeft: "auto", flexShrink: 1 }]}>
            {action("Projects", "Folder", onShowProjects)}
            {action("Timeline", "CalendarClock", onShowTimeline)}
            {action("Show Grid", "LayoutGrid", onShowGrid)}
          </View>
        </View>
        {keys.length > 0 ? <SessionNotices theme={theme} sessions={sessions} host={null} /> : null}
        {unreachable.map(({ serverId, label }) => (
          <Text key={serverId} style={{ color: colors.foregroundMuted, fontSize: 12 }}>
            {`${label} is not connected. Its pinned sessions not shown here: ${missing.get(serverId)}.`}
          </Text>
        ))}
      </View>
      <View style={{ flex: 1 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {items.length === 0 ? (
          <Text style={{ color: colors.foregroundMuted, padding: 24, textAlign: "center" }}>{empty}</Text>
        ) : width > 0 ? (
          <FlatList
            data={cardRows}
            keyExtractor={(row: Row) => row.key}
            contentContainerStyle={{ padding: 6 }}
            keyboardShouldPersistTaps="handled"
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            extraData={{ theme, live, density, now, visibleKeys, appActive, columns, hosts, stallMinutes }}
            renderItem={({ item: row }: { item: Row }) => (
              <View style={{ flexDirection: "row" }}>
                {row.items.map((item) => {
                  const active = appActive && visibleKeys.has(item.key);
                  return (
                    <View key={item.key} style={{ width: `${100 / columns}%` }}>
                      {item.kind === "agent" ? (
                        <AgentTile
                          agent={item.ref} theme={theme} density={density} active={active} now={now} live={live}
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
