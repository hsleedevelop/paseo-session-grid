import { memo, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, AppState, Image, StyleSheet, View } from "react-native";
import { labAtlas, labAtlasSize, labSprites } from "./agent-lab-art";
import { labMotionAtlas, labMotionAtlasSize, labMotionSprites } from "./agent-lab-motion-art";
import type { AgentStatusFilter } from "./filters";

export type LabTile = keyof typeof labSprites;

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

const still = () => false;
export const LabCharacter = memo(function LabCharacter({ tile, scale, status, look }: {
  tile: LabTile; scale: number; status: AgentStatusFilter; look: number;
}) {
  const cycle = cycles[status];
  const animated = useSyncExternalStore(subscribe, () => playing && cycle[(beat + look * 3) % cycle.length] === 1, still);
  return <LabSprite tile={tile} scale={scale} alternate={animated} />;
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

const styles = StyleSheet.create({ atlas: { position: "absolute" } });
