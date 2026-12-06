import type { PluginTheme } from "@getpaseo/plugin";
import { memo } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { AgentStatusFilter } from "./filters";
import { officeAtlas, officeAtlasSize, officeTiles, type OfficeTile } from "./office-atlas";
import { statusColor } from "./palette";

export const OFFICE_SEAT_WIDTH = 128;
const avatars = ["agentRust", "agentTeal", "agentPlum"] as const;
const statusSymbol: Record<AgentStatusFilter, string> = {
  waiting: "!",
  running: "·",
  error: "×",
  finished: "✓",
  idle: "z",
  closed: "–",
};

export const OfficeSprite = memo(function OfficeSprite({ tile, width, height, upperBody = false }: {
  tile: OfficeTile;
  width: number;
  height: number;
  upperBody?: boolean;
}) {
  const { x, y, w, h } = officeTiles[tile];
  const visibleHeight = upperBody ? Math.round(h * 0.72) : h;
  const scale = Math.min(width / w, height / visibleHeight);
  return (
    <View style={[styles.sprite, { width: w * scale, height: visibleHeight * scale }]} aria-hidden pointerEvents="none">
      <Image
        source={officeAtlas}
        resizeMode="stretch"
        fadeDuration={0}
        style={{
          position: "absolute", left: -x * scale, top: -y * scale,
          width: officeAtlasSize * scale, height: officeAtlasSize * scale,
        }}
      />
    </View>
  );
});

export function OfficeStation({ theme, agentKey, status, resting = false }: {
  theme: PluginTheme;
  agentKey?: string;
  status?: AgentStatusFilter;
  resting?: boolean;
}) {
  const seated = resting || status === "running";
  return (
    <View style={styles.station} aria-hidden pointerEvents="none">
      <View style={resting ? styles.couch : styles.desk}>
        <OfficeSprite tile={resting ? "couch" : "desk"} width={116} height={79} />
      </View>
      {agentKey && status ? (
        <>
          <View style={resting ? styles.restingPerson : status === "running" ? styles.workingPerson : styles.person}>
            <OfficeSprite
              tile={avatars[avatarIndex(agentKey)]}
              width={seated ? 36 : 48}
              height={seated ? 39 : 61}
              upperBody={seated}
            />
          </View>
          <View style={[styles.signal, { borderColor: statusColor(theme, status) }]}>
            <Text style={[styles.mark, { color: statusColor(theme, status) }]}>{statusSymbol[status]}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

function avatarIndex(key: string): number {
  let hash = 0;
  for (let index = 0; index < key.length; index++) {
    hash = (Math.imul(hash, 31) + key.charCodeAt(index)) >>> 0;
  }
  return hash % avatars.length;
}

const styles = StyleSheet.create({
  sprite: { overflow: "hidden", flexShrink: 0 },
  station: { width: OFFICE_SEAT_WIDTH - 8, height: 94 },
  desk: { position: "absolute", left: 1, bottom: 0 },
  couch: { position: "absolute", left: 2, bottom: 2 },
  person: { position: "absolute", left: 58, top: 17 },
  workingPerson: { position: "absolute", left: 26, top: 44 },
  restingPerson: { position: "absolute", left: 41, top: 31 },
  signal: {
    position: "absolute", right: 11, top: 2, width: 20, height: 20,
    borderWidth: 2, backgroundColor: "#fff3d8", alignItems: "center", justifyContent: "center",
  },
  mark: { fontSize: 13, fontWeight: "900", lineHeight: 16 },
});
