import type { PluginTheme } from "@getpaseo/plugin";
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import type { AgentStatusFilter } from "./filters";
import { providerColor, statusColor, withAlpha } from "./palette";

// Each letter is one pixel. The sitting and standing poses share the same head and palette.
const character = [
  "..hhh..",
  ".hhhhh.",
  ".hsssh.",
  ".sdsds.",
  "..sss..",
  ".ccccc.",
  "scccccs",
  "..ccc..",
] as const;

const seatedLegs = ["..d.d..", ".dd.dd."];
const standingLegs = ["..ddd..", "..d.d..", ".dd.dd."];
const idlePose = [".......", ".......", "..hhh..", ".hhhhh.", ".hsssh.", ".sdsss.", "..sss..", ".ccccc.", "scccccs", "..ddd.."];

const marks: Record<AgentStatusFilter, readonly string[]> = {
  running: [".....", ".#.#.", "#####", ".#.#.", "....."],
  waiting: [".###.", "#...#", "...#.", ".....", "..#.."],
  error: ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  finished: ["....#", "...#.", "#.#..", ".#...", "....."],
  idle: ["####.", "...#.", "..#..", ".#...", ".####"],
  closed: [".....", ".....", ".###.", ".....", "....."],
};

export const LobbyDesk = memo(function LobbyDesk({ theme, provider, status }: {
  theme: PluginTheme;
  provider: string;
  status: AgentStatusFilter;
}) {
  const { colors } = theme;
  const accent = statusColor(theme, status);
  const standing = status === "waiting" || status === "finished";
  const pose = status === "idle" ? idlePose : [...character, ...(standing ? standingLegs : seatedLegs)];
  const palette = {
    h: colors.foregroundMuted, s: colors.foreground, c: providerColor(theme, provider), d: colors.surface0, "#": accent,
  };

  return (
    <View aria-hidden style={[styles.scene, { backgroundColor: withAlpha(colors.foreground, 0.045) }]}>
      <View style={[styles.wall, { backgroundColor: colors.surface2, borderBottomColor: colors.border }]} />
      <View style={[styles.rug, { backgroundColor: withAlpha(accent, 0.10), borderColor: withAlpha(accent, 0.24) }]} />
      <View style={[styles.desk, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <View style={[styles.monitor, { backgroundColor: colors.surface0, borderColor: colors.foregroundMuted }]}>
          <View style={{ width: 9, height: 2, backgroundColor: withAlpha(accent, status === "idle" ? 0.28 : 0.85) }} />
          {status === "running" ? <View style={{ width: 5, height: 2, backgroundColor: withAlpha(accent, 0.45) }} /> : null}
        </View>
        <View style={[styles.keyboard, { backgroundColor: colors.foregroundMuted }]} />
      </View>
      <View style={[styles.character, standing && styles.standing]}>
        <Pixels pattern={pose} palette={palette} />
      </View>
      <View style={[styles.mark, { backgroundColor: colors.surface0, borderColor: withAlpha(accent, 0.55) }]}>
        <Pixels pattern={marks[status]} palette={palette} />
      </View>
    </View>
  );
});

function Pixels({ pattern, palette }: { pattern: readonly string[]; palette: Readonly<Record<string, string>> }) {
  return pattern.map((row, y) => (
    <View key={y} style={styles.pixelRow}>
      {(row.match(/(.)\1*/g) ?? []).map((run, x) => (
        <View key={x} style={{ width: run.length * 2, height: 2, backgroundColor: palette[run[0]] }} />
      ))}
    </View>
  ));
}

const styles = StyleSheet.create({
  scene: { width: 80, height: 68, overflow: "hidden" },
  wall: { position: "absolute", top: 0, left: 0, right: 0, height: 12, borderBottomWidth: 2 },
  rug: { position: "absolute", left: 12, right: 12, bottom: 6, height: 18, borderWidth: 1 },
  desk: { position: "absolute", left: 10, right: 10, top: 22, height: 22, borderWidth: 2 },
  monitor: { position: "absolute", left: 7, top: -8, width: 24, height: 16, borderWidth: 2, padding: 2, gap: 2 },
  keyboard: { position: "absolute", left: 9, bottom: 3, width: 18, height: 3 },
  character: { position: "absolute", left: 34, bottom: 10 },
  standing: { left: 48, bottom: 14 },
  mark: { position: "absolute", right: 5, top: 4, padding: 3, borderWidth: 1 },
  pixelRow: { flexDirection: "row" },
});
