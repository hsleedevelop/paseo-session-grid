import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { agentStatusFilter, STATUS_LABEL, type AgentStatusFilter } from "./filters";
import { LobbyDesk } from "./lobby-desk";
import { OFFICE_SEAT_WIDTH, OfficeStation } from "./office-art";
import { statusColor, withAlpha } from "./palette";
import type { AgentLiveMap } from "./use-host-agents";

export const LOBBY_SEAT_WIDTH = 96;

type LobbySeatProps = {
  agent: AgentRef;
  theme: PluginTheme;
  navigation: PluginScreenProps["navigation"];
  dimmed: boolean;
} & (
  | { place: "room"; live: AgentLiveMap }
  | { place: "department"; status: AgentStatusFilter }
  | { place: "lounge"; status: AgentStatusFilter; department: string }
);

export const LobbySeat = memo(function LobbySeat(props: LobbySeatProps) {
  const { agent, theme, navigation, dimmed, place } = props;
  const details = useAgent(agent, (snapshot) => ({
    title: snapshot.title?.trim() || snapshot.provider,
    provider: snapshot.provider,
    status: place === "room" ? agentStatusFilter(snapshot, props.live) : props.status,
  }));
  if (!details) return null;

  const { colors } = theme;
  const { title, status, provider } = details;
  const label = [
    title, provider, STATUS_LABEL[status],
    place === "lounge" ? `Break room, ${props.department}` : null,
    dimmed ? "Outside current filters" : null,
  ].filter(Boolean).join(", ");
  const content = (
    <>
      <View style={{ opacity: dimmed ? 0.35 : 1 }}>
        {place === "room" ? (
          <LobbyDesk theme={theme} provider={provider} status={status} />
        ) : (
          <OfficeStation theme={theme} agentKey={agent.key} status={status} resting={place === "lounge"} />
        )}
      </View>
      <Text numberOfLines={1} style={[styles.agentName, place !== "room" && styles.officePlate, { color: dimmed ? colors.foregroundMuted : colors.foreground, backgroundColor: place === "room" ? undefined : colors.surface0 }]}>{title}</Text>
      {place === "lounge" ? (
        <Text numberOfLines={1} style={[styles.caption, styles.officePlate, { color: colors.foregroundMuted, backgroundColor: colors.surface0 }]}>{props.department}</Text>
      ) : (
        <SeatStatus theme={theme} status={status} dimmed={dimmed} opaque={place !== "room"} />
      )}
    </>
  );

  return navigation ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open agent ${label}`}
      onPress={() => navigation.openAgent({ agentId: agent.id, serverId: agent.hostId })}
      style={({ pressed }) => [
        styles.seat,
        place !== "room" && styles.officeSeat,
        { backgroundColor: pressed ? withAlpha(colors.accent, 0.15) : "transparent" },
      ]}
    >
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} style={[styles.seat, place !== "room" && styles.officeSeat]}>{content}</View>
  );
});

function SeatStatus({ theme, status, dimmed, opaque }: { theme: PluginTheme; status: AgentStatusFilter; dimmed: boolean; opaque: boolean }) {
  const color = statusColor(theme, status);
  return (
    <View style={[styles.status, { backgroundColor: opaque ? theme.colors.surface0 : withAlpha(color, dimmed ? 0.06 : 0.13) }]}>
      <Text style={{ color: dimmed ? theme.colors.foregroundMuted : color, fontSize: 10, fontWeight: "600" }}>
        {STATUS_LABEL[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  seat: { width: LOBBY_SEAT_WIDTH, alignItems: "center", paddingVertical: 6, paddingHorizontal: 4, borderRadius: 4, gap: 3 },
  officeSeat: { width: OFFICE_SEAT_WIDTH },
  agentName: { maxWidth: "100%", fontSize: 11, fontWeight: "600" },
  status: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3 },
  officePlate: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3 },
  caption: { maxWidth: "100%", fontSize: 10 },
});
