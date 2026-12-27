import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import type { Density } from "./filters";
import { withAlpha } from "./palette";
import { useStatusMotion, type Motion } from "./status-motion";

export const TILE_HEIGHT: Record<Density, number> = { simple: 104, standard: 236, detailed: 320 };
export const TILE_MIN_WIDTH = 320;

type Tone = "normal" | "muted" | "success" | "warning" | "danger" | "accent";

export interface BodyLine {
  key: string;
  text: string;
  tone: Tone;
}

export interface Pill {
  key: string;
  text: string;
  icon?: string;
  leading?: ReactNode;
  tone?: Tone;
  /** Brand or status color: tinted background, colored text and icon. */
  tint?: string;
}

export interface Meta {
  key: string;
  icon: string;
  text: string;
}

export interface Banner {
  text: string;
  tone: Tone;
  /** The thing being waited on, e.g. the command an approval is for. */
  label?: string;
  detail?: string | null;
}

const BODY_CHARS = 420;

export function toneColor(theme: PluginTheme, tone: Tone | undefined): string {
  const { colors } = theme;
  switch (tone) {
    case "muted":
      return colors.foregroundMuted;
    case "success":
      return colors.statusSuccess;
    case "warning":
      return colors.statusWarning;
    case "danger":
      return colors.statusDanger;
    case "accent":
      return colors.accent;
    default:
      return colors.foreground;
  }
}

/** A ring; filled in the middle while the session is active. */
/**
 * A ring; filled in the middle while the session is active. `spin` sweeps an arc around a running
 * ring, `pulse` breathes a waiting one.
 */
export function StatusRing({ color, filled, motion = null }: { color: string; filled: boolean; motion?: Motion | null }) {
  const value = useStatusMotion(motion);
  const ring = {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };
  const opacity = motion === "pulse" && value ? value.interpolate({ inputRange: [0, 1], outputRange: [1, 0.35] }) : 1;
  return (
    <Animated.View style={[ring, { borderColor: motion === "spin" ? withAlpha(color, 0.35) : color, opacity }]}>
      {filled ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} /> : null}
      {motion === "spin" && value ? (
        <Animated.View
          style={{
            position: "absolute",
            top: -1.5,
            left: -1.5,
            width: 14,
            height: 14,
            borderRadius: 7,
            borderWidth: 1.5,
            borderColor: "transparent",
            borderTopColor: color,
            transform: [{ rotate: value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
          }}
        />
      ) : null}
    </Animated.View>
  );
}

export function TileFrame(props: {
  theme: PluginTheme;
  density: Density;
  /** Session kind: a chat bubble or a terminal, at the title row's right end. */
  kindIcon: string;
  /** Replaces the kind icon, e.g. a provider logo for an agent running in a terminal. */
  kindNode?: ReactNode;
  /** Project in its own color, then the workspace. */
  breadcrumb: { project: string; workspace: string; color: string } | null;
  /** After the times at the bottom left, e.g. the prompt cache time. */
  footnote?: ReactNode;
  /** Bottom right, when the grid mixes hosts. */
  hostLabel: string | null;
  /** Buttons at the bottom right corner. */
  actions?: ReactNode;
  statusIcon: ReactNode;
  status: { text: string; color: string } | null;
  title: string;
  pills: readonly Pill[];
  banner: Banner | null;
  meta: readonly Meta[];
  body: readonly BodyLine[];
  mono: boolean;
  highlight: string | null;
  accessibilityLabel: string;
  onPress?: () => void;
}) {
  const { theme, density } = props;
  const { colors } = theme;
  const muted = colors.foregroundMuted;

  // The press target is a layer under the content, not its parent: the footer actions are buttons
  // too, and a button inside a button is invalid HTML on web. The content lets presses through.
  return (
    <View style={{ height: TILE_HEIGHT[density], margin: 6, borderRadius: 10, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.accessibilityLabel}
        disabled={!props.onPress}
        onPress={props.onPress}
        // `hovered` is set by React Native Web; native platforms never hover and skip the highlight.
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
          // Spelled out: absoluteFillObject is gone from the app's React Native, which left
          // this layer without a size on phones, so presses never reached it.
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: props.highlight ?? (hovered ? withAlpha(colors.accent, 0.55) : colors.border),
          backgroundColor: pressed
            ? withAlpha(colors.accent, 0.12)
            : props.highlight
              ? withAlpha(props.highlight, hovered ? 0.12 : 0.06)
              : hovered
                ? colors.surface2
                : colors.surface1,
        })}
      />
      <View pointerEvents="box-none" style={{ flex: 1, padding: 12, gap: 8 }}>
        <View aria-hidden pointerEvents="none" style={{ flex: 1, gap: 8 }}>
          {props.breadcrumb ? (
            <Text numberOfLines={1} style={{ color: muted, fontSize: 11 }}>
              <Text style={{ color: props.breadcrumb.color, fontWeight: "600" }}>{props.breadcrumb.project}</Text>
              {` › ${props.breadcrumb.workspace}`}
            </Text>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <View style={{ paddingTop: 2 }}>{props.statusIcon}</View>
            <Text
              numberOfLines={density === "simple" ? 1 : 2}
              // minWidth 0 lets a long unbroken title (a shell prompt) shrink instead of pushing the icons out.
              style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: 14, lineHeight: 19, fontWeight: "600" }}
            >
              {props.title}
            </Text>
            {props.status ? (
              <Text
                style={{
                  color: props.status.color,
                  backgroundColor: withAlpha(props.status.color, 0.16),
                  fontSize: 10,
                  fontWeight: "600",
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 6,
                  overflow: "hidden",
                }}
              >
                {props.status.text}
              </Text>
            ) : null}
            <View style={{ paddingTop: 2, flexShrink: 0 }}>
              {props.kindNode ?? <Icon name={props.kindIcon} size={14} color={muted} />}
            </View>
          </View>

          {props.pills.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {props.pills.map((pill) => (
                <View
                  key={pill.key}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    maxWidth: "100%",
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                    backgroundColor: pill.tint ? withAlpha(pill.tint, 0.16) : colors.surface2,
                  }}
                >
                  {pill.leading ??
                    (pill.icon ? (
                      <Icon name={pill.icon} size={12} color={pill.tint ?? toneColor(theme, pill.tone ?? "muted")} />
                    ) : null)}
                  <Text numberOfLines={1} style={{ color: pill.tint ?? toneColor(theme, pill.tone), fontSize: 11 }}>
                    {pill.text}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {props.banner ? (
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                <Text style={{ color: toneColor(theme, props.banner.tone), fontSize: 11, fontWeight: "600" }}>
                  {props.banner.text}
                </Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
              </View>
              {props.banner.label ? (
                <Text numberOfLines={3} style={{ color: colors.foreground, fontSize: 12, lineHeight: 17 }}>
                  <Text style={{ fontWeight: "700" }}>{props.banner.label}</Text>
                  {props.banner.detail ? ` · ${props.banner.detail}` : ""}
                </Text>
              ) : null}
            </View>
          ) : null}

          {props.body.length > 0 ? (
            <View style={{ flex: 1, justifyContent: "flex-end", overflow: "hidden" }}>
              {props.body.map((line) => (
                <Text
                  key={line.key}
                  numberOfLines={line.tone === "normal" ? 4 : 1}
                  style={{
                    color: toneColor(theme, line.tone),
                    fontSize: 11,
                    lineHeight: 15,
                    fontFamily: props.mono ? "monospace" : undefined,
                  }}
                >
                  {line.text.length > BODY_CHARS ? `…${line.text.slice(-BODY_CHARS)}` : line.text}
                </Text>
              ))}
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
        </View>

        {props.meta.length > 0 || props.footnote || props.hostLabel || props.actions ? (
          <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {props.meta.map((item) => (
              <View key={item.key} aria-hidden pointerEvents="none" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name={item.icon} size={12} color={muted} />
                <Text style={{ color: muted, fontSize: 11 }}>{item.text}</Text>
              </View>
            ))}
            {props.footnote ? <View aria-hidden pointerEvents="none">{props.footnote}</View> : null}
            <View pointerEvents="box-none" style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8 }}>
              {props.hostLabel ? (
                <View aria-hidden pointerEvents="none" style={{ flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Icon name="Monitor" size={12} color={muted} />
                  <Text numberOfLines={1} style={{ color: muted, fontSize: 11, flexShrink: 1 }}>
                    {props.hostLabel}
                  </Text>
                </View>
              ) : null}
              {props.actions ?? null}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}
