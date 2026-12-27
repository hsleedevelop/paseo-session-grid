import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Pressable, Text, View } from "react-native";

/** What a screen that only jumps to another session shows: `pending`, then why there was nowhere to go. */
export function JumpMessage({ theme, openScreen, message, pending }: Pick<PluginScreenProps, "theme" | "openScreen"> & {
  message: string | null;
  pending: string;
}) {
  const { colors } = theme;
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24, backgroundColor: colors.surface0 }}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.foregroundMuted, textAlign: "center" }}>
        {message ?? pending}
      </Text>
      {message ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => openScreen({ screenId: "grid", params: { view: "grid", at: String(Date.now()) } })}
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
        >
          <Text style={{ color: colors.foreground }}>Open session grid</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
