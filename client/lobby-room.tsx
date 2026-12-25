import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, useWorkspace, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { memo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { labSprites } from "./agent-lab-art";
import { STATUS_LABEL, type AgentStatusFilter } from "./filters";
import { hostOfficeBackgrounds } from "./host-office-art";
import { officeStyles, type OfficeStyleId } from "./host-office-style";
import {
  LabCharacter,
  LabDeskShadow,
  LabEmote,
  LabGroundShadow,
  LabInterns,
  LabSprite,
  LabStatusGlow,
  labLookIndex,
  type LabTile,
} from "./lab-sprite";
import {
  finishedQuip,
  idleQuip,
  lobbyEmote,
  lobbyPose,
  runningActivityText,
  waitingActivityText,
} from "./lobby-flavor";
import { roomDesks, roomLoungeSpots, roomPoint, roomSize } from "./lobby-room-art";
import { statusColor, withAlpha } from "./palette";
import { agentPinKey } from "./pins-model";
import { PinButton, PinnableSeat, useSeatName } from "./pins";
import { liveKey, type AgentLiveMap } from "./use-host-agents";

type Navigation = PluginScreenProps["navigation"];

type RoomSpot = {
  point: readonly [number, number, number?];
  zone: "desk" | "lounge";
  room?: "Lounge" | "Quiet Room";
  poseHint?: "lying" | "stretching";
  deskIndex?: number;
};

interface RoomPlacement {
  agent: AgentRef;
  status: AgentStatusFilter;
  spot?: RoomSpot;
}

function assignRoomSeats(agents: readonly AgentRef[], statuses: ReadonlyMap<string, AgentStatusFilter>) {
  const placed: (RoomPlacement & { spot: RoomSpot })[] = [];
  const overflow: RoomPlacement[] = [];
  const occupiedDesks = new Set<number>();
  let deskCursor = 0;
  let loungeCursor = 0;

  // Give idle agents priority on the four resting spots (right sofa, left cot, right beanbag, left massage chair).
  const nonIdle: { agent: AgentRef; status: AgentStatusFilter }[] = [];
  for (const agent of agents) {
    const status = statuses.get(agent.key) ?? "idle";
    if (status === "idle") {
      if (loungeCursor < roomLoungeSpots.length) {
        const slot = roomLoungeSpots[loungeCursor++];
        placed.push({ agent, status, spot: { point: slot.point, zone: "lounge", room: slot.room, poseHint: "poseHint" in slot ? slot.poseHint : undefined } });
      } else {
        overflow.push({ agent, status });
      }
    } else {
      nonIdle.push({ agent, status });
    }
  }

  for (const { agent, status } of nonIdle) {
    if (status === "finished" && loungeCursor < roomLoungeSpots.length) {
      const slot = roomLoungeSpots[loungeCursor++];
      placed.push({ agent, status, spot: { point: slot.point, zone: "lounge", room: slot.room } });
    } else if (deskCursor < roomDesks.length) {
      const idx = deskCursor++;
      occupiedDesks.add(idx);
      placed.push({ agent, status, spot: { point: roomDesks[idx], zone: "desk", deskIndex: idx } });
    } else {
      overflow.push({ agent, status });
    }
  }

  // Depth-sort back to front by projected floor Y.
  placed.sort((a, b) => roomPoint(a.spot.point[0], a.spot.point[1]).y - roomPoint(b.spot.point[0], b.spot.point[1]).y);
  return { placed, overflow, occupiedDesks };
}

const RoomSeat = memo(function RoomSeat({ agent, status, spot, scale, theme, matching, live, now, navigation }: RoomPlacement & {
  scale: number; theme: PluginTheme;
  matching: ReadonlySet<string>; live: AgentLiveMap; now: number; navigation: Navigation;
}) {
  const details = useAgent(agent, snapshot => ({
    title: snapshot.title?.trim() || snapshot.provider,
    workspace: snapshot.workspace,
    lastActivityAt: snapshot.lastActivityAt,
  }));
  const workspace = useWorkspace(details?.workspace ?? "", snapshot => snapshot.branch ?? snapshot.title ?? snapshot.name);
  const pinKey = agentPinKey(agent.hostId, agent.id);
  const name = useSeatName(pinKey, details?.title ?? "");
  if (!details) return null;
  const dimmed = !matching.has(agent.key);
  const { title, lastActivityAt } = details;
  const liveEntry = live.get(liveKey(agent.hostId, agent.id));
  const subagents = liveEntry?.subagents ?? [];
  const internLabel = subagents.length > 0 ? `${subagents.length} ${subagents.length === 1 ? "intern" : "interns"}` : null;
  const zoneName = spot?.room ?? (spot?.zone === "lounge" ? "Lounge" : null);
  const label = [title, STATUS_LABEL[status], internLabel, zoneName, workspace, dimmed ? "Outside current filters" : null].filter(Boolean).join(", ");
  const press = () => navigation?.openAgent({ agentId: agent.id, serverId: agent.hostId });

  if (!spot) {
    return (
      <View style={styles.overflowRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open agent ${label}`} disabled={!navigation} onPress={press}
          style={({ pressed }) => [styles.overflowSeat, {
            borderColor: theme.colors.border, opacity: dimmed ? 0.35 : 1,
            backgroundColor: pressed ? withAlpha(theme.colors.accent, 0.15) : theme.colors.surface1,
          }]}>
          <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize: 12 }}>{title}</Text>
          <Text style={{ color: statusColor(theme, status), fontSize: 11 }}>
            {subagents.length > 0 ? `${STATUS_LABEL[status]} · +${subagents.length}` : STATUS_LABEL[status]}
          </Text>
        </Pressable>
        <PinButton theme={theme} pinKey={pinKey} title={title} />
      </View>
    );
  }

  const [u, v, lift = 0] = spot.point;
  const point = roomPoint(u, v, lift);
  const look = labLookIndex(agent.key);
  const atDesk = spot.zone === "desk" && (status === "running" || status === "waiting" || status === "error");
  const roomHint = spot.room ?? (spot.zone === "lounge" ? "Lounge" : undefined);
  const pose = lobbyPose(status, { atDesk, room: roomHint, key: agent.key, poseHint: spot.poseHint });
  const sprite = `${pose}${look}` as LabTile;
  const spriteInfo = labSprites[sprite];
  const emote = lobbyEmote(status, { room: roomHint, hasPending: (liveEntry?.pending.length ?? 0) > 0, key: agent.key });
  const compactSeat = scale < 0.5;
  const subtitle =
    status === "waiting"
      ? waitingActivityText(liveEntry?.pending ?? [], liveEntry?.attentionSince, now)
      : status === "running"
        ? subagents.length > 0
          ? `Running · +${subagents.length} ${subagents.length === 1 ? "intern" : "interns"}`
          : runningActivityText(null, liveEntry?.turnStartedAt, 0, now)
        : status === "finished"
          ? finishedQuip(agent.key, now, roomHint)
          : status === "idle"
            ? idleQuip(agent.key, lastActivityAt, now)
            : status === "error"
              ? "Something broke!"
              : STATUS_LABEL[status];
  const accentBar = statusColor(theme, status);
  const subtitleColor =
    status === "waiting" || status === "error"
      ? accentBar
      : status === "finished"
        ? "#2a6250"
        : "#3d4b55";

  if (spot.zone === "desk") {
    return (
      <PinnableSeat theme={theme} pinKey={pinKey} title={title} label={`Open agent ${label}`} disabled={!navigation} onPress={press}
        hitSlop={compactSeat ? 8 : 4}
        style={[styles.seat, { left: (point.x - 24) * scale, top: (point.y - 48) * scale, width: 48 * scale, height: 52 * scale }]}
        pressStyle={(pressed) => [styles.seatPress, {
          opacity: dimmed ? 0.35 : 1,
          backgroundColor: pressed ? withAlpha(theme.colors.accent, 0.15) : "transparent",
        }]}>
        <LabDeskShadow offsetX={4} offsetY={4} scale={scale} />
        {atDesk ? <LabStatusGlow status={status} scale={scale} offsetX={4} offsetY={4} /> : null}
        {!atDesk ? (
          <View pointerEvents="none" style={{ position: "absolute", left: 4 * scale, top: 4 * scale }}>
            <LabSprite tile="empty" scale={scale} />
          </View>
        ) : null}
        <View pointerEvents="none" style={{ position: "absolute", left: (atDesk ? 4 : 16) * scale, top: (atDesk ? 4 : 24) * scale }}>
          <LabCharacter tile={sprite} scale={scale} status={status} look={look} />
        </View>
        {atDesk && subagents.length > 0 ? (
          <LabInterns agentKey={agent.key} subagents={subagents} scale={scale} offsetX={4} offsetY={4} />
        ) : null}
        <View pointerEvents="none" style={[styles.emote, { right: 0, top: 0 }]}>
          <LabEmote tile={emote} scale={scale} phase={look} />
        </View>
        <View pointerEvents="none" style={[styles.bubbleWrap, { width: 94 * scale, left: -23 * scale, bottom: 52 * scale + 1 }]}>
          <View style={[styles.bubble, { borderLeftColor: accentBar }]}>
            <Text numberOfLines={1} style={[styles.name, { fontSize: Math.max(8, 10 * scale) }]}>{name}</Text>
            {compactSeat ? null : (
              <Text numberOfLines={1} style={{ color: subtitleColor, fontSize: Math.max(8, 9 * scale), lineHeight: Math.max(10, 11 * scale) }}>{subtitle}</Text>
            )}
          </View>
          <View style={styles.bubbleTail} />
        </View>
      </PinnableSeat>
    );
  }

  // Cafe or Lounge character spot (no desk).
  const seatW = Math.max(24, spriteInfo.w + 8);
  const seatH = spriteInfo.h + 8;
  return (
    <PinnableSeat theme={theme} pinKey={pinKey} title={title} label={`Open agent ${label}`} disabled={!navigation} onPress={press}
      hitSlop={compactSeat ? 8 : 4}
      style={[styles.seat, { left: (point.x - seatW / 2) * scale, top: (point.y - seatH + 4) * scale, width: seatW * scale, height: seatH * scale }]}
      pressStyle={(pressed) => [styles.seatPress, {
        opacity: dimmed ? 0.35 : 1,
        backgroundColor: pressed ? withAlpha(theme.colors.accent, 0.15) : "transparent",
      }]}>
      {lift === 0 ? <LabGroundShadow width={spriteInfo.w * 0.85} left={(seatW - spriteInfo.w * 0.85) / 2} bottom={3} scale={scale} /> : null}
      <View pointerEvents="none" style={{ position: "absolute", left: ((seatW - spriteInfo.w) / 2) * scale, top: 4 * scale }}>
        <LabCharacter tile={sprite} scale={scale} status={status} look={look} />
      </View>
      <View pointerEvents="none" style={[styles.emote, { right: -6 * scale, top: -4 * scale }]}>
        <LabEmote tile={emote} scale={scale} phase={look} />
      </View>
      <View pointerEvents="none" style={[styles.bubbleWrap, { width: 94 * scale, left: (seatW / 2 - 47) * scale, bottom: seatH * scale + 3 * scale }]}>
        <View style={[styles.bubble, { borderLeftColor: accentBar }]}>
          <Text numberOfLines={1} style={[styles.name, { fontSize: Math.max(8, 10 * scale) }]}>{name}</Text>
          {compactSeat ? null : (
            <Text numberOfLines={1} style={{ color: subtitleColor, fontSize: Math.max(8, 9 * scale), lineHeight: Math.max(10, 11 * scale) }}>{subtitle}</Text>
          )}
        </View>
        <View style={styles.bubbleTail} />
      </View>
    </PinnableSeat>
  );
});

export const LobbyProjectRoom = memo(function LobbyProjectRoom({
  width: roomWidth,
  title,
  agents,
  statuses,
  workspaceCount,
  hostLabel,
  theme,
  navigation,
  matching,
  live,
  officeStyle = "lab",
  now = Date.now(),
}: {
  width?: number;
  officeStyle?: OfficeStyleId;
  title: string;
  agents: readonly AgentRef[];
  statuses: ReadonlyMap<string, AgentStatusFilter>;
  workspaceCount: number;
  hostLabel: string | null;
  theme: PluginTheme;
  navigation: Navigation;
  matching: ReadonlySet<string>;
  live: AgentLiveMap;
  now?: number;
}) {
  const [viewportWidth, setViewportWidth] = useState(0);
  const width = viewportWidth || roomWidth || roomSize.width;
  const scale = width / roomSize.width;
  const { placed, overflow, occupiedDesks } = assignRoomSeats(agents, statuses);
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
          {roomDesks.map(([u, v], index) => {
            if (occupiedDesks.has(index)) return null;
            const point = roomPoint(u, v);
            return (
              <View key={index} pointerEvents="none" style={[styles.seat, { left: (point.x - 20) * scale, top: (point.y - 44) * scale }]}>
                <LabDeskShadow scale={scale} />
                <LabSprite tile="empty" scale={scale} />
              </View>
            );
          })}
          {placed.map(({ agent, status, spot }) => (
            <RoomSeat key={agent.key} agent={agent} status={status} spot={spot} scale={scale}
              theme={theme} matching={matching} live={live} now={now} navigation={navigation} />
          ))}
        </View>
      </View>
      {overflow.length > 0 ? (
        <View style={styles.overflow}>
          <Text accessibilityRole="header" style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>More sessions ({overflow.length})</Text>
          {overflow.map(({ agent, status }) => (
            <RoomSeat key={agent.key} agent={agent} status={status} scale={scale}
              theme={theme} matching={matching} live={live} now={now} navigation={navigation} />
          ))}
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
  seat: { position: "absolute" },
  seatPress: { flex: 1, borderRadius: 4 },
  emote: { position: "absolute" },
  bubbleWrap: { position: "absolute", alignItems: "center" },
  bubble: {
    width: "100%", alignItems: "center", backgroundColor: "rgba(255, 249, 236, 0.96)",
    borderColor: "#223442", borderWidth: 1, borderLeftWidth: 3, borderRadius: 4,
    paddingHorizontal: 4, paddingVertical: 1,
  },
  bubbleTail: {
    width: 5, height: 3, backgroundColor: "#223442", borderBottomLeftRadius: 2, borderBottomRightRadius: 2,
  },
  name: { maxWidth: "100%", color: "#1c2630", fontWeight: "700" },
  overflow: { gap: 6, padding: 10 },
  overflowRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  overflowSeat: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 4, padding: 8, minHeight: 40 },
});
