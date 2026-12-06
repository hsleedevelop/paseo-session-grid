import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, useWorkspace, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { memo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { agentStatusFilter, STATUS_LABEL, type AgentStatusFilter } from "./filters";
import { LabCharacter, LabSprite, labLookIndex, type LabTile } from "./lab-sprite";
import { roomDesks, roomPoint, roomSize } from "./lobby-room-art";
import { hostOfficeBackgrounds } from "./host-office-art";
import { officeStyles, type OfficeStyleId } from "./host-office-style";
import { statusColor, withAlpha } from "./palette";
import type { AgentLiveMap } from "./use-host-agents";

type Navigation = PluginScreenProps["navigation"];
const emotes: Record<AgentStatusFilter, LabTile> = {
  running: "thinking", waiting: "alert", error: "fail", finished: "check", idle: "zzz", closed: "zzz",
};

const RoomSeat = memo(function RoomSeat({ agent, index, scale, theme, matching, live, navigation }: {
  agent: AgentRef; index?: number; scale: number; theme: PluginTheme;
  matching: ReadonlySet<string>; live: AgentLiveMap; navigation: Navigation;
}) {
  const details = useAgent(agent, snapshot => ({
    title: snapshot.title?.trim() || snapshot.provider,
    status: agentStatusFilter(snapshot, live),
    workspace: snapshot.workspace,
  }));
  const workspace = useWorkspace(details?.workspace ?? "", snapshot => snapshot.branch ?? snapshot.title ?? snapshot.name);
  if (!details) return null;
  const dimmed = !matching.has(agent.key);
  const { title, status } = details;
  const label = [title, STATUS_LABEL[status], workspace, dimmed ? "Outside current filters" : null].filter(Boolean).join(", ");
  const press = () => navigation?.openAgent({ agentId: agent.id, serverId: agent.hostId });

  if (index === undefined) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Open agent ${label}`} disabled={!navigation} onPress={press}
        style={({ pressed }) => [styles.overflowSeat, {
          borderColor: theme.colors.border, opacity: dimmed ? 0.35 : 1,
          backgroundColor: pressed ? withAlpha(theme.colors.accent, 0.15) : theme.colors.surface1,
        }]}>
        <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize: 12 }}>{title}</Text>
        <Text style={{ color: statusColor(theme, status), fontSize: 11 }}>{STATUS_LABEL[status]}</Text>
      </Pressable>
    );
  }

  const [u, v] = roomDesks[index];
  const point = roomPoint(u, v);
  const look = labLookIndex(agent.key);
  const atDesk = status === "running" || status === "waiting" || status === "error";
  const sprite = `${atDesk ? status : status === "idle" ? "resting" : "standing"}${look}` as LabTile;
  const compactSeat = scale < 0.5;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open agent ${label}`} disabled={!navigation} onPress={press}
      hitSlop={compactSeat ? 8 : 4}
      style={({ pressed }) => [styles.seat, {
        left: (point.x - 24) * scale, top: (point.y - 48) * scale, width: 48 * scale, height: 52 * scale,
        opacity: dimmed ? 0.35 : 1,
        backgroundColor: pressed ? withAlpha(theme.colors.accent, 0.15) : "transparent",
      }]}>
      {!atDesk ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 4 * scale, top: 4 * scale }}>
          <LabSprite tile="empty" scale={scale} />
        </View>
      ) : null}
      <View pointerEvents="none" style={{ position: "absolute", left: (atDesk ? 4 : 16) * scale, top: (atDesk ? 4 : 24) * scale }}>
        <LabCharacter tile={sprite} scale={scale} status={status} look={look} />
      </View>
      <View pointerEvents="none" style={[styles.emote, { right: 0, top: 0 }]}>
        <LabSprite tile={emotes[status]} scale={scale} />
      </View>
      <View pointerEvents="none" style={[styles.bubble, { width: 92 * scale, left: -22 * scale, bottom: 52 * scale + 2 }]}>
        <Text numberOfLines={1} style={[styles.name, { fontSize: Math.max(8, 10 * scale) }]}>{title}</Text>
        {compactSeat ? null : (
          <Text numberOfLines={1} style={{ color: "#3d4b55", fontSize: Math.max(8, 9 * scale), lineHeight: Math.max(10, 11 * scale) }}>{STATUS_LABEL[status]}</Text>
        )}
      </View>
    </Pressable>
  );
});

export const LobbyProjectRoom = memo(function LobbyProjectRoom({ width: roomWidth, title, agents, workspaceCount, hostLabel, theme, navigation, matching, live, officeStyle = "lab" }: {
  width?: number;
  officeStyle?: OfficeStyleId;
  title: string; agents: readonly AgentRef[]; workspaceCount: number; hostLabel: string | null; theme: PluginTheme;
  navigation: Navigation; matching: ReadonlySet<string>; live: AgentLiveMap;
}) {
  const [viewportWidth, setViewportWidth] = useState(0);
  const width = viewportWidth || roomWidth || roomSize.width;
  const scale = width / roomSize.width;
  const overflow = agents.slice(roomDesks.length);
  const art = officeStyles[officeStyle];
  return (
    <View testID="lobby-project-room" style={[styles.room, { width: roomWidth ?? "100%", borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }]}>
      <View style={[styles.header, { backgroundColor: theme.colors.surface2, borderColor: theme.colors.border, borderTopWidth: 3, borderTopColor: art.accent }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.heading, { color: theme.colors.foreground }]}>{title}</Text>
          <Text numberOfLines={1} style={[styles.subtitle, { color: theme.colors.foregroundMuted }]}>
            {[hostLabel, `${workspaceCount} ${workspaceCount === 1 ? "workspace" : "workspaces"}`].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>{agents.length} {agents.length === 1 ? "agent" : "agents"}</Text>
      </View>
      <View style={[styles.viewport, { backgroundColor: art.backdrop }]} onLayout={({ nativeEvent }) => setViewportWidth(nativeEvent.layout.width)}>
        <View testID="project-room-scene" style={{ width, height: roomSize.height * scale }}>
          <Image source={hostOfficeBackgrounds[officeStyle].room} fadeDuration={0} resizeMode="stretch" accessible={false} style={StyleSheet.absoluteFill} />
          {roomDesks.slice(agents.length).map(([u, v], index) => {
            const point = roomPoint(u, v);
            return <View key={index} pointerEvents="none" style={[styles.seat, { left: (point.x - 20) * scale, top: (point.y - 44) * scale }]}>
              <LabSprite tile="empty" scale={scale} />
            </View>;
          })}
          {agents.slice(0, roomDesks.length).map((agent, index) => <RoomSeat key={agent.key} agent={agent} index={index} scale={scale}
            theme={theme} matching={matching} live={live} navigation={navigation} />)}
        </View>
      </View>
      {overflow.length > 0 ? (
        <View style={styles.overflow}>
          <Text accessibilityRole="header" style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>More sessions ({overflow.length})</Text>
          {overflow.map(agent => <RoomSeat key={agent.key} agent={agent} scale={scale} theme={theme} matching={matching} live={live} navigation={navigation} />)}
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  room: { minWidth: 0, borderWidth: 1, borderRadius: 8, overflow: "hidden" },
  header: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1 },
  heading: { fontSize: 13, fontWeight: "700" },
  subtitle: { fontSize: 11, marginTop: 2 },
  viewport: { backgroundColor: "#141b2b" },
  seat: { position: "absolute", borderRadius: 4 },
  emote: { position: "absolute" },
  bubble: { position: "absolute", alignItems: "center", backgroundColor: "#fff8e8", borderColor: "#244556", borderWidth: 1, borderRadius: 3, paddingHorizontal: 3, paddingVertical: 1 },
  name: { maxWidth: "100%", color: "#1f2a33", fontWeight: "700" },
  overflow: { gap: 6, padding: 10 },
  overflowSeat: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 4, padding: 8, minHeight: 40 },
});
