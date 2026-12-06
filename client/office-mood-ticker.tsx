import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { memo, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { OfficeMood } from "./lobby-flavor";
import { withAlpha } from "./palette";
import { useAppActive } from "./use-app-active";

/** Wall clock for lobby wait times and periodic chatter; pauses in background. */
export function useLobbyNow(intervalMs = 15_000): number {
  const active = useAppActive();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [active, intervalMs]);
  return now;
}

function moodColor(theme: PluginTheme, tone: OfficeMood["tone"]): string {
  const { colors } = theme;
  switch (tone) {
    case "danger":
      return colors.statusDanger;
    case "warning":
      return colors.statusWarning;
    case "accent":
      return colors.accent;
    case "success":
      return colors.statusSuccess;
    default:
      return colors.foregroundMuted;
  }
}

export const OfficeMoodTicker = memo(function OfficeMoodTicker({
  mood,
  theme,
  navigation,
  variant = "inline",
}: {
  mood: OfficeMood;
  theme: PluginTheme;
  navigation: PluginScreenProps["navigation"];
  variant?: "inline" | "bar";
}) {
  const color = moodColor(theme, mood.tone);
  const { urgentAgent, actionLabel } = mood;
  const canJump = Boolean(urgentAgent && actionLabel && navigation);
  const openUrgent = () => {
    if (!urgentAgent || !navigation) return;
    navigation.openAgent({ agentId: urgentAgent.id, serverId: urgentAgent.hostId });
  };

  return (
    <View
      testID="office-mood-ticker"
      style={[
        variant === "bar" ? styles.bar : styles.inline,
        {
          backgroundColor: withAlpha(color, variant === "bar" ? 0.1 : 0.12),
          borderColor: withAlpha(color, variant === "bar" ? 0.35 : 0.4),
        },
      ]}
    >
      <View style={styles.headlineRow}>
        <Icon name={mood.icon} size={12} color={color} />
        <Text numberOfLines={1} style={[styles.headline, { color: mood.tone === "muted" ? theme.colors.foregroundMuted : theme.colors.foreground }]}>
          {mood.headline}
        </Text>
      </View>
      {canJump ? (
        <Pressable
          testID="office-mood-bell"
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel}, ${mood.headline}`}
          onPress={openUrgent}
          style={({ pressed }) => [
            styles.bell,
            {
              backgroundColor: pressed ? withAlpha(color, 0.28) : withAlpha(color, 0.18),
              borderColor: withAlpha(color, 0.65),
            },
          ]}
        >
          <Icon name={mood.icon === "Flame" ? "Flame" : mood.icon === "Coffee" ? "Coffee" : "Bell"} size={11} color={color} />
          <Text numberOfLines={1} style={[styles.bellText, { color }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  inline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "100%",
    flexShrink: 1,
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginHorizontal: 12,
    marginTop: 8,
  },
  headlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
  },
  headline: {
    fontSize: 11,
    fontWeight: "600",
    flexShrink: 1,
  },
  bell: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
    flexShrink: 0,
  },
  bellText: {
    fontSize: 10,
    fontWeight: "700",
  },
});
