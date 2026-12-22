import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { useRef } from "react";
import { Platform, Pressable } from "react-native";
import { withAlpha } from "./palette";
import { revealInSidebar, type RevealTarget } from "./web";

/** Shows the card's workspace in Paseo's sidebar and keeps the grid open. Web and desktop only. */
export function RevealAction({ target, theme }: { target: RevealTarget; theme: PluginTheme }) {
  const toast = useToast();
  // A second press while groups are opening would fold them again.
  const busy = useRef(false);
  if (Platform.OS !== "web") return null;
  const color = theme.colors.foregroundMuted;

  const reveal = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await revealInSidebar(target, theme.colors.accent);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      busy.current = false;
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Reveal in sidebar"
      onPress={() => void reveal()}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        paddingHorizontal: 5,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: withAlpha(color, 0.5),
        backgroundColor: pressed || hovered ? withAlpha(color, 0.16) : "transparent",
      })}
    >
      <Icon name="LocateFixed" size={12} color={color} />
    </Pressable>
  );
}
