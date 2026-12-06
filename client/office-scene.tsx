import type { ReactNode } from "react";
import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OFFICE_SEAT_WIDTH, OfficeSprite } from "./office-art";

export const OFFICE_MAX_WIDTH = 1180;
export const OFFICE_WALL_WIDTH = 8;
const WIDE_AISLE = 56;
const COMPACT_AISLE = 24;

export interface OfficeLayout {
  sideBySide: boolean;
  seatsPerRoom: number;
  aisleWidth: number;
}

export function officeLayout(width: number): OfficeLayout {
  const sideBySide = width >= 704;
  const aisleWidth = sideBySide ? WIDE_AISLE : COMPACT_AISLE;
  const roomWidth = (width - 2 * OFFICE_WALL_WIDTH - aisleWidth) / (sideBySide ? 2 : 1);
  return { sideBySide, seatsPerRoom: Math.max(1, Math.floor((roomWidth - 16) / OFFICE_SEAT_WIDTH)), aisleWidth };
}

const day = {
  wall: "#415a61", wallLight: "#618087", wallTrim: "#c5ad7e", baseboard: "#655246",
  boards: "#bf925c", seam: "#9b734e", plank: "#d6aa75", aisle: "#cbbca1", aisleLine: "#b1a38a",
  lounge: "#648a7b", loungeEdge: "#466957", sign: "#283e42", signText: "#fff3d8", signMuted: "#e0d5bf",
};
const night: typeof day = {
  wall: "#263443", wallLight: "#496074", wallTrim: "#a19171", baseboard: "#463a36",
  boards: "#846142", seam: "#684d3c", plank: "#9c754f", aisle: "#756f64", aisleLine: "#9c9482",
  lounge: "#3c605c", loungeEdge: "#305048", sign: "#1e2b34", signText: "#fff3d8", signMuted: "#dfd3bd",
};
export type OfficePalette = typeof day;

export function officePalette(surface: string): OfficePalette {
  const hex = /^#([\da-f]{6})$/i.exec(surface)?.[1];
  if (!hex) return day;
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4), 16);
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 < 100 ? night : day;
}

const plankPositions = ["20%", "40%", "60%", "80%"] as const;

const Floorboards = memo(function Floorboards({ art }: { art: OfficePalette }) {
  return (
    <View aria-hidden pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: art.boards }]}>
      {plankPositions.map((top, index) => (
        <View key={top} style={[styles.plank, { top, backgroundColor: art.seam }]}>
          <View style={[styles.plankJoin, {
            left: index % 2 === 0 ? "28%" : "73%",
            backgroundColor: art.seam,
          }]} />
          <View style={[styles.plankLight, { backgroundColor: art.plank }]} />
        </View>
      ))}
    </View>
  );
});

export const OfficeBackWall = memo(function OfficeBackWall({ art, layout }: { art: OfficePalette; layout: OfficeLayout }) {
  return (
    <View aria-hidden style={[styles.backWall, { backgroundColor: art.wall, borderColor: art.wallLight }]}>
      <View style={[styles.trim, { backgroundColor: art.wallTrim }]} />
      <OfficeSprite tile="window" width={layout.sideBySide ? 148 : 104} height={56} />
      <View style={[styles.door, {
        width: layout.aisleWidth, borderColor: art.wallTrim, backgroundColor: art.baseboard,
        left: layout.sideBySide ? "50%" : 0, marginLeft: layout.sideBySide ? -layout.aisleWidth / 2 : 0,
      }]}>
        <View style={[styles.doorInset, { borderColor: art.wallLight }]} />
      </View>
      {layout.sideBySide
        ? <OfficeSprite tile="window" width={148} height={56} />
        : <OfficeSprite tile="plant" width={33} height={45} />}
      <View style={[styles.baseboard, { backgroundColor: art.baseboard }]} />
    </View>
  );
});

export function OfficeBand({ art, layout, left, right, last = false }: {
  art: OfficePalette;
  layout: OfficeLayout;
  left?: ReactNode;
  right: ReactNode;
  last?: boolean;
}) {
  return (
    <View style={[styles.band, { borderColor: art.wall }]}>
      <Floorboards art={art} />
      {layout.sideBySide ? <View style={styles.wing}>{left}</View> : null}
      <View aria-hidden style={[styles.aisle, {
        width: layout.aisleWidth,
        backgroundColor: art.aisle,
        borderColor: art.aisleLine,
      }]}>
        <View style={[styles.aisleStripe, { backgroundColor: art.aisleLine }]} />
      </View>
      <View style={styles.wing}>{right}</View>
      {last ? <View aria-hidden pointerEvents="none" style={[styles.frontEdge, { backgroundColor: art.wall }]} /> : null}
    </View>
  );
}

export function OfficeRoom({ art, title, count, lounge, innerWall, children }: {
  art: OfficePalette;
  title?: string;
  count?: string;
  lounge: boolean;
  innerWall: "left" | "right";
  children: ReactNode;
}) {
  return (
    <View style={[styles.room, lounge && { backgroundColor: art.lounge }]}>
      {lounge ? (
        <View aria-hidden pointerEvents="none" style={[styles.carpet, { borderColor: art.loungeEdge }]} />
      ) : null}
      {title ? (
        <>
          <View style={[styles.partition, { borderColor: art.wallLight, backgroundColor: art.wall }]} aria-hidden />
          <View style={styles.roomTop}>
            <View style={[styles.plaque, { backgroundColor: art.sign }]}>
              <Text accessibilityRole="header" numberOfLines={1} style={[styles.roomName, { color: art.signText }]}>{title}</Text>
              {count ? <Text numberOfLines={1} style={[styles.count, { color: art.signMuted }]}>{count}</Text> : null}
            </View>
            <OfficeSprite tile={lounge ? "plant" : "bookcase"} width={52} height={47} />
          </View>
        </>
      ) : null}
      <View aria-hidden pointerEvents="none" style={[
        styles.innerWall,
        innerWall === "left" ? { left: 0 } : { right: 0 },
        { backgroundColor: art.wall, borderColor: art.wallLight },
      ]} />
      <View style={styles.stations}>{children}</View>
    </View>
  );
}

export function OfficeNook({ art }: { art: OfficePalette }) {
  return (
    <View aria-hidden style={styles.nook}>
      <View style={[styles.nookRug, { backgroundColor: art.lounge, borderColor: art.loungeEdge }]}>
        <OfficeSprite tile="coffee" width={83} height={62} />
        <OfficeSprite tile="plant" width={51} height={65} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backWall: {
    height: 82, borderLeftWidth: OFFICE_WALL_WIDTH, borderRightWidth: OFFICE_WALL_WIDTH,
    borderTopWidth: 5, flexDirection: "row", alignItems: "center", justifyContent: "space-around",
  },
  trim: { position: "absolute", bottom: 14, left: 0, right: 0, height: 3 },
  baseboard: { position: "absolute", bottom: 0, left: 0, right: 0, height: 7 },
  door: { position: "absolute", bottom: 5, height: 59, borderTopWidth: 5, borderLeftWidth: 4, borderRightWidth: 4, padding: 4 },
  doorInset: { flex: 1, borderWidth: 2 },
  band: { flexDirection: "row", position: "relative", borderLeftWidth: OFFICE_WALL_WIDTH, borderRightWidth: OFFICE_WALL_WIDTH },
  plank: { position: "absolute", left: 0, right: 0, height: 1 },
  plankJoin: { position: "absolute", top: -20, width: 2, height: 21 },
  plankLight: { position: "absolute", top: 1, width: "100%", height: 2 },
  wing: { flex: 1, minWidth: 0 },
  aisle: { alignItems: "center", borderLeftWidth: 1, borderRightWidth: 1 },
  aisleStripe: { width: 2, flex: 1, opacity: 0.55 },
  frontEdge: { position: "absolute", left: 0, right: 0, bottom: 0, height: 6 },
  room: { flex: 1, minWidth: 0, position: "relative" },
  partition: { height: 8, borderTopWidth: 3 },
  innerWall: { width: 6, height: 34, position: "absolute", top: 0, borderTopWidth: 3 },
  roomTop: { minHeight: 53, flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingHorizontal: 13, gap: 8 },
  plaque: { gap: 1, flexShrink: 1, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 2, marginTop: 5 },
  roomName: { fontSize: 13, fontWeight: "700" },
  count: { fontSize: 10 },
  carpet: { position: "absolute", top: 6, bottom: 7, left: 9, right: 9, borderWidth: 2 },
  stations: { flexDirection: "row", justifyContent: "space-evenly", minHeight: 98, paddingHorizontal: 8, paddingBottom: 11 },
  nook: { flex: 1, minHeight: 126, alignItems: "center", justifyContent: "center", padding: 11 },
  nookRug: {
    flexDirection: "row", justifyContent: "center", alignItems: "center",
    gap: 12, maxWidth: "100%", paddingHorizontal: 12, paddingVertical: 5, borderWidth: 3,
  },
});
