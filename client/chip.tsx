import type { PluginTheme } from "@getpaseo/plugin";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { withAlpha } from "./palette";

export function Chip(props: {
  theme: PluginTheme;
  label: string;
  role?: "button" | "tab";
  count?: number;
  selected: boolean;
  disabled?: boolean;
  dotColor?: string;
  /** Shown before the label instead of the dot, e.g. a provider icon. */
  leading?: ReactNode;
  /** Selected chips fill with this color instead of the accent. */
  tint?: string;
  onPress: () => void;
}) {
  const { colors } = props.theme;
  return (
    <Pressable
      accessibilityRole={props.role ?? "button"}
      aria-selected={props.role === "tab" ? props.selected : undefined}
      accessibilityState={{ selected: props.selected, disabled: props.disabled }}
      accessibilityLabel={props.count === undefined ? props.label : `${props.label}, ${props.count}`}
      disabled={props.disabled}
      onPress={props.onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: props.selected ? (props.tint ?? colors.accent) : colors.border,
        backgroundColor: props.selected ? (props.tint ? withAlpha(props.tint, 0.2) : colors.accent) : colors.surface1,
        opacity: props.disabled ? 0.45 : 1,
      }}
    >
      {props.leading ?? null}
      {!props.leading && props.dotColor ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: props.dotColor }} /> : null}
      <Text
        style={{
          color: props.selected ? (props.tint ?? colors.accentForeground) : colors.foreground,
          fontSize: 12,
          fontWeight: props.selected ? "600" : "400",
        }}
      >
        {props.label}
        {props.count === undefined ? "" : ` ${props.count}`}
      </Text>
    </Pressable>
  );
}
