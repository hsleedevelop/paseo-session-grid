import type { PluginTheme } from "@getpaseo/plugin";
import { Text } from "react-native";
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
