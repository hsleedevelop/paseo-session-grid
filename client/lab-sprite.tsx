import { memo, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, AppState, Image, StyleSheet, Text, View } from "react-native";
import { labAtlas, labAtlasSize, labSprites } from "./agent-lab-art";
import { labMotionAtlas, labMotionAtlasSize, labMotionSprites } from "./agent-lab-motion-art";
import type { AgentStatusFilter } from "./filters";
import type { ProviderSubagent } from "./use-provider-subagents";

export type LabTile = keyof typeof labSprites;
export type LabEmoteTile = "alert" | "question" | "fail" | "check" | "zzz" | "thinking" | "readyCup" | "readySpark";

export function labLookIndex(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash, 31) + key.charCodeAt(i);
  return (hash >>> 0) % 8;
}

const listeners = new Set<() => void>();
let releaseClock: (() => void) | undefined;
let beat = 0;
let playing = false;

// All mounted characters share one slow clock. Only a changed sprite rerenders.
function startClock() {
  let timer: ReturnType<typeof setInterval> | undefined;
  let reduced = true;
  let active = AppState.currentState !== "background";
  let disposed = false;
  let preferenceChanged = false;
  const notify = () => listeners.forEach(listener => listener());
  function update() {
    playing = active && !reduced;
    if (playing && timer === undefined) {
      timer = setInterval(() => { beat += 1; notify(); }, 260);
    } else if (!playing && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    notify();
  }
  const app = AppState.addEventListener("change", state => {
    active = state !== "background";
    update();
  });
  const preference = AccessibilityInfo.addEventListener("reduceMotionChanged", enabled => {
    preferenceChanged = true;
    reduced = enabled;
    update();
  });
  void AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
    if (disposed || preferenceChanged) return;
    reduced = enabled;
    update();
  }).catch(() => undefined);
  return () => {
    disposed = true;
    clearInterval(timer);
    app.remove();
    preference?.remove();
    beat = 0;
    playing = false;
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  releaseClock ??= startClock();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    releaseClock?.();
    releaseClock = undefined;
  };
}

const cycles: Record<AgentStatusFilter, readonly number[]> = {
  running: [0, 1, 0, 1, 0, 0, 0],
  waiting: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
  error: [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
  idle: [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0],
  finished: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
  closed: [0],
};

const emoteCycles: Partial<Record<LabEmoteTile, readonly number[]>> = {
  thinking: [0, 1, 0, 0],
  zzz: [0, 0, 0, 1, 1, 1],
  readyCup: [0, 0, 1, 1, 0],
  readySpark: [0, 0, 0, 0, 0, 1, 0, 0, 0],
};

const internCycle: readonly number[] = [0, 1, 0, 1, 0, 0];
const internSlots: readonly (readonly [number, number])[] = [
  [28, 26],
  [-2, 26],
  [30, 14],
];

const still = () => false;
export const LabCharacter = memo(function LabCharacter({ tile, scale, status, look }: {
  tile: LabTile; scale: number; status: AgentStatusFilter; look: number;
}) {
  const cycle = cycles[status];
  const animated = useSyncExternalStore(subscribe, () => playing && cycle[(beat + look * 3) % cycle.length] === 1, still);
  return <LabSprite tile={tile} scale={scale} alternate={animated} />;
});

export const LabEmote = memo(function LabEmote({ tile, scale, phase = 0 }: {
  tile: LabEmoteTile; scale: number; phase?: number;
}) {
  const cycle = emoteCycles[tile];
  const animated = useSyncExternalStore(
    subscribe,
    () => Boolean(cycle && playing && cycle[(beat + phase * 2) % cycle.length] === 1),
    still,
  );
  return <LabSprite tile={tile} scale={scale} alternate={animated} />;
});

const LabIntern = memo(function LabIntern({ look, scale, phase }: { look: number; scale: number; phase: number }) {
  const animated = useSyncExternalStore(
    subscribe,
    () => playing && internCycle[(beat + phase * 2 + look) % internCycle.length] === 1,
    still,
  );
  return <LabSprite tile={`intern${look}` as LabTile} scale={scale} alternate={animated} />;
});

/** Mini subagent "interns" that pop up around a desk while provider subagents are running. */
export const LabInterns = memo(function LabInterns({ agentKey, subagents, scale, offsetX = 0, offsetY = 0 }: {
  agentKey: string;
  subagents: readonly ProviderSubagent[];
  scale: number;
  offsetX?: number;
  offsetY?: number;
}) {
  if (subagents.length === 0) return null;
  const shown = subagents.slice(0, internSlots.length);
  const extra = subagents.length - shown.length;
  const internScale = scale * 0.68;
  return (
    <View accessible={false} aria-hidden pointerEvents="none" style={StyleSheet.absoluteFill}>
      {shown.map((subagent, index) => {
        const [x, y] = internSlots[index];
        const look = labLookIndex(`${agentKey}:intern:${subagent.id}`);
        return (
          <View key={subagent.id} style={[styles.atlas, { left: (x + offsetX) * scale, top: (y + offsetY) * scale }]}>
            <LabIntern look={look} scale={internScale} phase={index + 1} />
          </View>
        );
      })}
      {extra > 0 ? (
        <View style={[styles.internBadge, { left: (26 + offsetX) * scale, top: (35 + offsetY) * scale }]}>
          <Text style={[styles.internBadgeText, { fontSize: Math.max(7, Math.round(6.5 * scale)) }]}>{`+${extra}`}</Text>
        </View>
      ) : null}
    </View>
  );
});

export const LabSprite = memo(function LabSprite({ tile, scale, alternate = false }: {
  tile: LabTile; scale: number; alternate?: boolean;
}) {
  const { x, y, w, h } = labSprites[tile];
  const motion = tile in labMotionSprites ? labMotionSprites[tile as keyof typeof labMotionSprites] : undefined;
  const [motionLoaded, setMotionLoaded] = useState(false);
  const showMotion = alternate && motionLoaded;
  return (
    <View accessible={false} aria-hidden pointerEvents="none" style={{ width: w * scale, height: h * scale, overflow: "hidden" }}>
      <Image source={labAtlas} fadeDuration={0} resizeMode="stretch" style={[styles.atlas, {
        left: -x * scale, top: -y * scale, width: labAtlasSize * scale, height: labAtlasSize * scale,
        opacity: showMotion ? 0 : 1,
      }]} />
      {motion ? (
        <Image source={labMotionAtlas} onLoad={() => setMotionLoaded(true)} fadeDuration={0} resizeMode="stretch" style={[styles.atlas, {
          left: -motion.x * scale, top: -motion.y * scale,
          width: labMotionAtlasSize * scale, height: labMotionAtlasSize * scale, opacity: showMotion ? 1 : 0,
        }]} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  atlas: { position: "absolute" },
  internBadge: {
    position: "absolute",
    backgroundColor: "#244556",
    borderColor: "#fff8e8",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 3,
    paddingVertical: 0.5,
  },
  internBadgeText: {
    color: "#fff8e8",
    fontWeight: "700",
    lineHeight: 9,
  },
});
