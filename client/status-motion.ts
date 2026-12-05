import { useEffect } from "react";
import { AccessibilityInfo, Animated, Easing, Platform } from "react-native";

export type Motion = "spin" | "pulse";

/*
 * One animated value per motion for the whole plugin: every running ring shares one rotation and
 * every waiting ring one pulse, so dozens of cards still drive two loops. A loop runs only while
 * some ring uses it, and not at all when the system asks for reduced motion.
 */
const useNativeDriver = Platform.OS !== "web";
const drivers: Record<Motion, { value: Animated.Value; users: number; loop: Animated.CompositeAnimation | null }> = {
  spin: { value: new Animated.Value(0), users: 0, loop: null },
  pulse: { value: new Animated.Value(0), users: 0, loop: null },
};

function start(motion: Motion) {
  const driver = drivers[motion];
  driver.value.setValue(0);
  driver.loop =
    motion === "spin"
      ? Animated.loop(
          Animated.timing(driver.value, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver }),
        )
      : Animated.loop(
          Animated.sequence([
            Animated.timing(driver.value, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver }),
            Animated.timing(driver.value, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver }),
          ]),
        );
  driver.loop.start();
}

let reduceMotion = false;
void AccessibilityInfo.isReduceMotionEnabled?.()
  .then((enabled) => {
    reduceMotion = enabled;
  })
  .catch(() => undefined);

/** The shared animated value for `motion`, or null when no motion should play. */
export function useStatusMotion(motion: Motion | null): Animated.Value | null {
  const active = motion !== null && !reduceMotion;
  useEffect(() => {
    if (!active || !motion) return;
    const driver = drivers[motion];
    driver.users += 1;
    if (driver.users === 1) start(motion);
    return () => {
      driver.users -= 1;
      if (driver.users === 0) {
        driver.loop?.stop();
        driver.loop = null;
      }
    };
  }, [active, motion]);
  return active && motion ? drivers[motion].value : null;
}
