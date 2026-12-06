import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { memo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { labSprites } from "./agent-lab-art";
import { hostOfficeBackgrounds } from "./host-office-art";
import { officeStyles, type OfficeStyleId } from "./host-office-style";
import { STATUS_LABEL, STATUS_RANK, type AgentStatusFilter } from "./filters";
import {
  LabCharacter,
  LabDeskShadow,
  LabEmote,
  LabGroundShadow,
  LabInterns,
  LabSprite,
  LabStatusGlow,
  labLookIndex,
  sofaTileForStyle,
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
import { statusColor } from "./palette";
import { useAgentTail } from "./use-agent-tail";
import { liveKey, type AgentLiveMap } from "./use-host-agents";

export type LabAgent = { ref: AgentRef; project: string; status: AgentStatusFilter };

type Point = readonly [number, number, number?];
type Position = { room: string; point: Point; desk?: boolean; poseHint?: "lying" | "stretching" };
type Navigation = PluginScreenProps["navigation"];

const SIZE = { width: 800, height: 454 };
// Desks in a row sit 32 units apart vertically and the closest pair 89 apart across, so bubbles this wide do not overlap.
const BUBBLE_WIDTH = 86;
const MIN_WIDTH = 600;
// Placed along upper walls / entry margins so zone tags never collide with desk speech bubbles.
const rooms = {
  "Studio": [64, 4, 34],
  "Focus Area": [52, 198, 22],
  "Lounge": [368, 12, 34],
  "Coffee Bar": [392, 169, 17],
  "Quiet Room": [379, 253, 17],
} as const satisfies Record<string, Point>;

// Layout coordinates share the projection used to draw the approved backdrop.
const desks: readonly Position[] = [
  ...([[55, 64], [119, 64], [182, 64], [119, 126], [182, 119]] as const).map(point => ({ room: "Studio", point, desk: true })),
  ...([[53, 267], [106, 251], [169, 251]] as const).map(point => ({ room: "Focus Area", point, desk: true })),
  { room: "Studio", point: [76, 110], desk: true },
  { room: "Focus Area", point: [169, 283], desk: true },
];

const loungeSofa = [344, 73] as const;
const resting: readonly Position[] = [
  { room: "Lounge", point: [344, 73, 4] },
  { room: "Quiet Room", point: [314, 276, 11], poseHint: "lying" },
  { room: "Lounge", point: [378, 72] },
  { room: "Quiet Room", point: [363, 288, 8] },
  { room: "Lounge", point: [278, 82, 3] },
];
const completed: readonly Position[] = [
  { room: "Coffee Bar", point: [327, 184] },
  { room: "Lounge", point: [298, 66], poseHint: "stretching" },
  { room: "Coffee Bar", point: [282, 190] },
  { room: "Lounge", point: [378, 72] },
];

// Keep globally assigned seats fixed, then use seats vacated by other projects.
// Search/status filters only dim people; they never participate in placement.
function placeAgents(agents: readonly LabAgent[], positions: readonly Position[], project: string | null) {
  const visible = (agent: LabAgent) => project === null || agent.project === project;
  const placed = agents.slice(0, positions.length)
    .map((agent, index) => ({ agent, position: positions[index] })).filter(({ agent }) => visible(agent));
  const occupied = new Set(placed.map(({ position }) => position));
  const vacancies = positions.filter(position => !occupied.has(position));
  const remaining = agents.slice(positions.length).filter(visible);
  return {
    placed: [...placed, ...remaining.slice(0, vacancies.length).map((agent, index) => ({ agent, position: vacancies[index] }))],
    overflow: remaining.slice(vacancies.length),
  };
}

function projectPoint([u, v, lift = 0]: Point, scale: number) {
  return { x: (342 + u - v) * scale, y: (70 + Math.round((u + v) / 2) - lift) * scale };
}

function anchored(tile: LabTile, point: Point, scale: number) {
  const { w, h } = labSprites[tile];
  const { x, y } = projectPoint(point, scale);
  return { left: x - w * scale / 2, top: y - h * scale };
}

const LabSeat = memo(function LabSeat({ agent, position, scale, theme, live, navigation, dimmed }: {
  agent: LabAgent;
  position?: Position;
  scale: number;
  theme: PluginTheme;
  live: AgentLiveMap;
  navigation: Navigation;
  dimmed: boolean;
}) {
  const title = useAgent(agent.ref, snapshot => snapshot.title?.trim() || snapshot.provider);
  if (!title) return null;
  const { colors } = theme;
  const { ref, status } = agent;
  const liveEntry = live.get(liveKey(ref.hostId, ref.id));
  const subagents = liveEntry?.subagents ?? [];
  const press = navigation ? () => navigation.openAgent({ agentId: ref.id, serverId: ref.hostId }) : undefined;
  const internLabel = subagents.length > 0 ? `${subagents.length} ${subagents.length === 1 ? "intern" : "interns"}` : null;
  const label = [title, STATUS_LABEL[status], internLabel, position?.room, dimmed ? "Outside current filters" : null].filter(Boolean).join(", ");

  if (!position) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`Open agent ${label}`} disabled={!press} onPress={press}
        style={[styles.overflowSeat, { borderColor: colors.border, opacity: dimmed ? 0.52 : 1 }]}>
        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 12 }}>{title}</Text>
        <Text style={{ color: statusColor(theme, status), fontSize: 11 }}>
          {subagents.length > 0 ? `${STATUS_LABEL[status]} · +${subagents.length}` : STATUS_LABEL[status]}
        </Text>
      </Pressable>
    );
  }

  const pose = lobbyPose(status, {
    atDesk: Boolean(position.desk),
    room: position.room,
    key: ref.key,
    poseHint: position.poseHint,
  });
  const look = labLookIndex(ref.key);
  const tile = `${pose}${look}` as LabTile;
  const sprite = labSprites[tile];
  const emote = lobbyEmote(status, {
    room: position.room,
    hasPending: (liveEntry?.pending.length ?? 0) > 0,
    key: ref.key,
  });
  const showShadow = pose !== "lying" && (position.point[2] ?? 0) === 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open agent ${label}`}
      disabled={!press}
      onPress={press}
      hitSlop={4}
      style={({ pressed }) => [styles.seat, anchored(tile, position.point, scale), {
        opacity: dimmed ? 0.42 : pressed ? 0.72 : 1,
      }]}
    >
      {showShadow ? (
        position.desk ? (
          <LabDeskShadow scale={scale} />
        ) : (
          <LabGroundShadow width={sprite.w * 0.85} left={sprite.w * 0.075} bottom={-1} scale={scale} />
        )
      ) : null}
      {position.desk ? <LabStatusGlow status={status} scale={scale} /> : null}
      <LabCharacter tile={tile} scale={scale} status={status} look={look} />
      {position.desk && subagents.length > 0 ? (
        <LabInterns agentKey={ref.key} subagents={subagents} scale={scale} />
      ) : null}
      <View pointerEvents="none" style={[styles.emote, position.desk ? null : { top: -7 * scale, right: -8 * scale }]}>
        <LabEmote tile={emote} scale={scale} phase={look} />
      </View>
    </Pressable>
  );
});

// The activity line: the approval being asked for, the newest timeline line, or timed office chatter.
function useActivity(
  agent: LabAgent,
  live: AgentLiveMap,
  now: number,
  room: string,
  lastActivityAt: string | null,
): string | null {
  const { ref, status } = agent;
  const tail = useAgentTail(ref, status === "running" || status === "error", status === "running");
  const liveEntry = live.get(liveKey(ref.hostId, ref.id));
  if (status === "waiting") {
    return waitingActivityText(liveEntry?.pending ?? [], liveEntry?.attentionSince, now);
  }
  if (status === "running") {
    const line = tail.lines[tail.lines.length - 1];
    return runningActivityText(line?.text, liveEntry?.turnStartedAt, liveEntry?.subagents.length ?? 0, now);
  }
  if (status === "error") {
    const line = [...tail.lines].reverse().find(item => item.kind === "error");
    const text = line?.text.replace(/\s+/g, " ").trim();
    return text || "Something broke!";
  }
  if (status === "finished") return finishedQuip(ref.key, now, room);
  if (status === "idle") return idleQuip(ref.key, lastActivityAt, now);
  return null;
}

const LabBubble = memo(function LabBubble({ agent, position, scale, theme, live, now, dimmed }: {
  agent: LabAgent;
  position: Position;
  scale: number;
  theme: PluginTheme;
  live: AgentLiveMap;
  now: number;
  dimmed: boolean;
}) {
  const snapshot = useAgent(agent.ref, item => ({
    title: item.title?.trim() || item.provider,
    lastActivityAt: item.lastActivityAt,
  }));
  const activity = useActivity(agent, live, now, position.room, snapshot?.lastActivityAt ?? null);
  if (!snapshot) return null;
  const pose = lobbyPose(agent.status, {
    atDesk: Boolean(position.desk),
    room: position.room,
    key: agent.ref.key,
    poseHint: position.poseHint,
  });
  const tile = `${pose}${labLookIndex(agent.ref.key)}` as LabTile;
  const { left, top } = anchored(tile, position.point, scale);
  const sprite = labSprites[tile];
  const width = BUBBLE_WIDTH * scale;
  const fontSize = Math.max(8, Math.min(11, 7 * scale));
  // Tight lines keep a two-line bubble under the 32-unit gap between desk rows, even at 600px.
  const lineHeight = Math.round(fontSize * 1.15);
  const accentBar = statusColor(theme, agent.status);
  const activityColor =
    agent.status === "waiting" || agent.status === "error"
      ? accentBar
      : agent.status === "finished"
        ? "#2a6250"
        : "#3d4b55";
  return (
    <View aria-hidden pointerEvents="none" style={[styles.bubbleWrap, {
      left: left + sprite.w * scale / 2 - width / 2, top: position.desk ? top : top - 4 * scale, width,
      opacity: dimmed ? 0.42 : 1, transform: [{ translateY: "-100%" }],
    }]}>
      <View style={[styles.bubble, { borderLeftColor: accentBar }]}>
        <Text numberOfLines={1} style={[styles.bubbleName, { fontSize, lineHeight }]}>{snapshot.title}</Text>
        {activity ? (
          <Text numberOfLines={1} style={{ fontSize: fontSize - 1, lineHeight: lineHeight - 1, color: activityColor }}>
            {activity}
          </Text>
        ) : null}
      </View>
      <View style={styles.bubbleTail} />
    </View>
  );
});

export const AgentLab = memo(function AgentLab({ agents, project, matching, live, theme, navigation, officeStyle = "lab", now = Date.now() }: {
  agents: readonly LabAgent[];
  project: string | null;
  matching: ReadonlySet<string>;
  live: AgentLiveMap;
  theme: PluginTheme;
  navigation: Navigation;
  officeStyle?: OfficeStyleId;
  now?: number;
}) {
  const [viewportWidth, setViewportWidth] = useState(0);
  const width = Math.max(MIN_WIDTH, viewportWidth);
  const scale = width / SIZE.width;
  const roomLabelSize = Math.max(9, Math.min(14, 7.5 * scale));
  const visible = (agent: LabAgent) => project === null || agent.project === project;
  const work = agents.filter(({ status }) => status === "running" || status === "waiting" || status === "error");
  const done = agents.filter(({ status }) => status === "finished");
  const idle = agents.filter(({ status }) => status === "idle");
  const workingSeats = placeAgents(work, desks, project);
  const finishedSeats = placeAgents(done, completed, project);
  const idleSeats = placeAgents(idle, resting, project);
  const placed = [...workingSeats.placed, ...finishedSeats.placed, ...idleSeats.placed];
  const occupiedDesks = new Set(workingSeats.placed.map(({ position }) => position));
  const overflow = [...workingSeats.overflow, ...finishedSeats.overflow, ...idleSeats.overflow,
    ...agents.filter(({ status }) => status === "closed")].filter(visible);
  overflow.sort((left, right) => STATUS_RANK[left.status] - STATUS_RANK[right.status]);
  const shown = placed.filter(({ agent }) => visible(agent)).sort((left, right) =>
    projectPoint(left.position.point, 1).y - projectPoint(right.position.point, 1).y,
  );
  const art = officeStyles[officeStyle];
  const sofaTile = sofaTileForStyle(officeStyle);

  return (
    <View onLayout={({ nativeEvent }) => setViewportWidth(Math.floor(nativeEvent.layout.width))}>
      <ScrollView horizontal showsHorizontalScrollIndicator={viewportWidth < MIN_WIDTH}
        scrollEnabled={viewportWidth < MIN_WIDTH} keyboardShouldPersistTaps="handled" style={[styles.viewport, { backgroundColor: art.backdrop }]}>
        <View testID="agent-lab-scene" style={{ width, height: SIZE.height * scale }}>
          <Image source={hostOfficeBackgrounds[officeStyle].floor} fadeDuration={0} resizeMode="stretch" accessibilityIgnoresInvertColors
            accessible={false} style={StyleSheet.absoluteFill} />
          <View pointerEvents="none" style={[styles.seat, anchored(sofaTile, loungeSofa, scale)]}>
            <LabGroundShadow width={30} left={1} bottom={-1} scale={scale} />
            <LabSprite tile={sofaTile} scale={scale} />
          </View>
          {desks.slice(0, Math.max(8, Math.min(work.length, desks.length))).map((desk, index) => (
            occupiedDesks.has(desk) ? null : (
              <View key={index} pointerEvents="none" style={[styles.seat, anchored("empty", desk.point, scale)]}>
                <LabDeskShadow scale={scale} />
                <LabSprite tile="empty" scale={scale} />
              </View>
            )
          ))}
          {Object.entries(rooms).map(([name, point]) => {
            const { x, y } = projectPoint(point, scale);
            return <Text key={name} style={[styles.room, { left: x, top: y, fontSize: roomLabelSize, backgroundColor: art.sign, borderColor: art.accent }]}>{name}</Text>;
          })}
          {shown.map(({ agent, position }) => (
            <LabSeat key={agent.ref.key} agent={agent} position={position} scale={scale}
              theme={theme} live={live} navigation={navigation} dimmed={!matching.has(agent.ref.key)} />
          ))}
          {shown.map(({ agent, position }) => (
            <LabBubble key={agent.ref.key} agent={agent} position={position} scale={scale}
              theme={theme} live={live} now={now} dimmed={!matching.has(agent.ref.key)} />
          ))}
        </View>
      </ScrollView>
      {overflow.length > 0 ? (
        <View style={styles.overflow}>
          <Text accessibilityRole="header" style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            More sessions ({overflow.length})
          </Text>
          <View style={styles.overflowRow}>
            {overflow.map(agent => (
              <LabSeat key={agent.ref.key} agent={agent} scale={scale} theme={theme}
                live={live} navigation={navigation} dimmed={!matching.has(agent.ref.key)} />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  viewport: { backgroundColor: "#141b2b", borderBottomLeftRadius: 6, borderBottomRightRadius: 6 },
  seat: { position: "absolute", borderRadius: 4 },
  emote: { position: "absolute", top: -1, right: 0 },
  room: {
    position: "absolute", color: "#fff3d9", backgroundColor: "#244556", borderColor: "#609e9f", borderWidth: 1,
    paddingHorizontal: 5, paddingVertical: 1.5, borderRadius: 3, fontWeight: "700", transform: [{ translateX: "-50%" }],
  },
  bubbleWrap: {
    position: "absolute", alignItems: "center", paddingBottom: 2,
  },
  bubble: {
    width: "100%", alignItems: "center", paddingHorizontal: 4, paddingVertical: 1,
    backgroundColor: "rgba(255, 249, 236, 0.96)", borderColor: "#223442", borderWidth: 1,
    borderLeftWidth: 3, borderRadius: 4,
  },
  bubbleTail: {
    width: 5, height: 3, backgroundColor: "#223442", borderBottomLeftRadius: 2, borderBottomRightRadius: 2,
  },
  bubbleName: { maxWidth: "100%", color: "#1c2630", fontWeight: "700" },
  overflow: { gap: 6, paddingVertical: 8 },
  overflowRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  overflowSeat: { flexDirection: "row", width: 225, maxWidth: "100%", gap: 8, borderWidth: 1, borderRadius: 4, padding: 8 },
});
