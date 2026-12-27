import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { nextCacheSort, type CacheLeft, type CacheSort } from "./cache-model";
import { Chip } from "./chip";
import { statusColor } from "./palette";
import type { Period, SessionState } from "./timeline-model";
import type { LiveSessions } from "./use-live-sessions";

export const STATE_LABEL: Record<SessionState, string> = {
  waiting: "Waiting",
  error: "Error",
  running: "Running",
  finished: "Unread",
  open: "Open",
  archived: "Archived",
};

export const PERIODS: readonly Period[] = ["today", "7d", "30d"];
export const PERIOD_LABEL: Record<Period, string> = { today: "Today", "7d": "7 days", "30d": "30 days" };

export function stateColor(theme: PluginTheme, state: SessionState): string {
  return statusColor(theme, state === "open" ? "idle" : state === "archived" ? "closed" : state);
}

const CACHE_SORT_LABEL = { off: "Cache time", low: "Cache: least first", high: "Cache: most first", loss: "Cache: most to lose" };
const CACHE_SORT_ICON = { off: "Snowflake", low: "ArrowUpNarrowWide", high: "ArrowDownWideNarrow", loss: "Flame" };

/** Sorts by prompt cache: least time left, most time left, most to lose, then off. */
export function CacheSortChip({ theme, sort, onSort }: { theme: PluginTheme; sort: CacheSort; onSort: (sort: CacheSort) => void }) {
  const { accent, accentForeground } = theme.colors;
  return (
    <Chip
      theme={theme}
      label={CACHE_SORT_LABEL[sort ?? "off"]}
      leading={<Icon name={CACHE_SORT_ICON[sort ?? "off"]} size={13} color={sort === null ? accent : accentForeground} />}
      selected={sort !== null}
      onPress={() => onSort(nextCacheSort(sort))}
    />
  );
}

/** How long a session's prompt cache still lasts and how much it holds, yellow when it is about to expire. */
export function CacheLabel({ theme, cache }: { theme: PluginTheme; cache: CacheLeft }) {
  const color = cache.soon ? theme.colors.statusWarning : theme.colors.foregroundMuted;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
      <Icon name="Snowflake" size={12} color={color} />
      <Text style={{ color, fontSize: 11, fontVariant: ["tabular-nums"] }}>{cache.text}</Text>
    </View>
  );
}

/** Says which hosts' sessions may be old or missing. */
export function SessionNotices({ theme, sessions, host }: { theme: PluginTheme; sessions: LiveSessions; host: string | null }) {
  const { colors } = theme;
  const { hosts, rows, errors, truncated } = sessions;
  const hostLabel = (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId;
  return (
    <>
      {hosts
        .filter(({ serverId, status }) => status !== "online" && (host === null || host === serverId) && rows.some((row) => row.hostId === serverId))
        .map(({ serverId, label }) => (
          <Text key={serverId} style={{ color: colors.foregroundMuted, fontSize: 12 }}>{`${label} is not connected. Showing its last list.`}</Text>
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
    </>
  );
}
