import type { PluginTheme } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { PINNED_SESSIONS } from "../shared/preferences";
import { withAlpha } from "./palette";
import { findPinSource, useHostPins } from "./pin-source";
import { mergePins, planPinSync, setDevicePin, splitPinKey } from "./pins-model";

export interface Pins {
  /** Newest pin first. */
  keys: readonly string[];
  status: "loading" | "ready" | "failed";
  /** `announce` confirms the change in a toast, for a press that has nothing on screen to change. */
  toggle: (key: string, announce?: boolean) => Promise<void>;
}

const NO_KEYS: readonly string[] = [];
const PinsContext = createContext<Pins>({ keys: NO_KEYS, status: "loading", toggle: async () => {} });
export const usePins = () => useContext(PinsContext);

/** The pins every host has, with this device's copy for hosts that are away. */
export function usePinStore(): Pins {
  const settings = useSettings(PINNED_SESSIONS);
  const hosts = useHostPins();
  const toast = useToast();
  const latest = useRef({ settings, hosts, toast });
  latest.current = { settings, hosts, toast };
  const busy = useRef(false);

  const toggle = useCallback(async (key: string, announce?: boolean) => {
    const { settings, hosts, toast } = latest.current;
    if (busy.current || settings.status === "loading") return;
    if (settings.status !== "ready") {
      toast.error(`Pins could not be read: ${settings.error}`);
      return;
    }
    busy.current = true;
    try {
      const device = settings.values;
      const pinned = !mergePins(device, hosts).includes(key);
      const { hostId, id } = splitPinKey(key);
      const source = findPinSource(hostId);
      if (!device.synced.includes(hostId)) {
        // Until the host has taken this device's pins, a pin left here would be sent to it again.
        if (!(await settings.save(setDevicePin(device, key, pinned, Date.now()), settings.revision))) {
          // Another window may have saved first: read its list, so the next press works.
          await settings.reload();
          toast.error("The pin was not saved. Try again.");
          return;
        }
      } else if (!source) {
        toast.error("The pin was not saved: the session's host is not connected.");
        return;
      }
      try {
        await source?.set(id, pinned);
      } catch (error) {
        toast.error(`The pin was not saved: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      if (announce) toast.show(pinned ? "Pinned to the pinboard" : "Removed from the pinboard");
    } finally {
      busy.current = false;
    }
  }, []);

  const values = settings.status === "ready" ? settings.values : null;
  const keys = useMemo(() => (values ? mergePins(values, hosts) : NO_KEYS), [values, hosts]);
  const status = settings.status === "ready" || settings.status === "loading" ? settings.status : "failed";
  return useMemo(() => ({ keys, status, toggle }), [keys, status, toggle]);
}

/**
 * Hands this device's own pins to their hosts, once for each, and keeps its copy of the hosts' pins
 * current. Like `usePinAction`, only for a component that keeps rendering.
 */
export function usePinSync() {
  const settings = useSettings(PINNED_SESSIONS);
  const hosts = useHostPins();
  const latest = useRef(settings);
  latest.current = settings;
  const revision = settings.status === "ready" ? settings.revision : null;
  useEffect(() => {
    const settings = latest.current;
    if (settings.status !== "ready") return;
    const { uploads, save } = planPinSync(settings.values, hosts);
    // The host answers with its new list, which runs this again. A failed one is sent again with the next change.
    for (const [hostId, pins] of uploads) findPinSource(hostId)?.add(pins).catch(() => {});
    if (save) {
      void settings.save(save, settings.revision).then((saved) => {
        // Another component may have saved the same list first.
        if (!saved) void latest.current.reload();
      });
    }
  }, [revision, hosts]);
}

/** One owner of the pins for every view. A context, so memoized seats and list rows repaint too. */
export function PinsProvider({ children }: { children: ReactNode }) {
  usePinSync();
  return <PinsContext.Provider value={usePinStore()}>{children}</PinsContext.Provider>;
}

function usePin(key: string) {
  const { keys, toggle } = usePins();
  return { pinned: keys.includes(key), toggle: () => void toggle(key) };
}

/** Pins a session to the pinboard, or takes it off. `quiet` has no outline until pinned, for long lists. */
export function PinButton({ pinKey, title, theme, quiet }: { pinKey: string; title: string; theme: PluginTheme; quiet?: boolean }) {
  const { pinned, toggle } = usePin(pinKey);
  const { accent, accentForeground, foregroundMuted } = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${pinned ? "Unpin" : "Pin"} ${title}`}
      hitSlop={6}
      onPress={toggle}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        paddingHorizontal: 5,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: pinned ? accent : quiet ? "transparent" : withAlpha(foregroundMuted, 0.5),
        backgroundColor: pinned ? withAlpha(accent, pressed || hovered ? 0.8 : 1) : pressed || hovered ? withAlpha(foregroundMuted, 0.16) : "transparent",
      })}
    >
      <Icon name="Pin" size={12} color={pinned ? accentForeground : foregroundMuted} />
    </Pressable>
  );
}

/** The name on a character's label. It carries the mark: labels overlap characters, not each other. */
export function useSeatName(pinKey: string, title: string): string {
  return usePin(pinKey).pinned ? `📌 ${title}` : title;
}

/**
 * A lobby character that opens its session. Characters are too small for a permanent button, so the
 * pin appears on hover or keyboard focus, and holding the character pins it on touch screens.
 */
export function PinnableSeat(props: {
  pinKey: string;
  title: string;
  theme: PluginTheme;
  label: string;
  disabled: boolean;
  onPress?: () => void;
  hitSlop: number;
  /** Position and size in the scene. */
  style: StyleProp<ViewStyle>;
  pressStyle: (pressed: boolean) => StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { pinned, toggle } = usePin(props.pinKey);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const { accent, accentForeground, foregroundMuted, surface0 } = props.theme.colors;
  const web = Platform.OS === "web";
  const shown = hovered || focused;
  return (
    <View
      // Raised while the pin shows, or a neighbour's label can cover it.
      style={[props.style, shown ? { zIndex: 1 } : null]}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pinned ? `${props.label}, Pinned` : props.label}
        accessibilityHint={web ? undefined : `Hold to ${pinned ? "unpin" : "pin"}`}
        disabled={props.disabled}
        onPress={props.onPress}
        onLongPress={toggle}
        hitSlop={props.hitSlop}
        style={({ pressed }) => props.pressStyle(pressed)}
      >
        {props.children}
      </Pressable>
      {web ? (
        // Kept while hidden for the keyboard, but it must not take a tap meant for the character.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${pinned ? "Unpin" : "Pin"} ${props.title}`}
          pointerEvents={shown ? "auto" : "none"}
          onPress={toggle}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            padding: 2,
            borderRadius: 4,
            borderWidth: 1,
            borderColor: pinned ? accent : foregroundMuted,
            backgroundColor: pinned ? accent : surface0,
            opacity: shown ? 1 : 0,
          }}
        >
          <Icon name="Pin" size={10} color={pinned ? accentForeground : foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}
