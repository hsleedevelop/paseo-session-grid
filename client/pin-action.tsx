import type { PluginScreenProps, PluginWorkspaceCommandContext } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { usePinStore, type Pins } from "./pins";
import { focusedPinKey } from "./pins-model";
import { shared } from "./shared-state";

export const PIN_SCREEN = "pin-session";

/** Pins or unpins the focused chat or terminal, for the shortcut and the Command Center. */
export function runPinAction({ workspace, workspaceLayout, openScreen }: PluginWorkspaceCommandContext) {
  const key = focusedPinKey(workspace.hostId, workspaceLayout.get());
  // Only a mounted component can reach the saved pins.
  const toggle = [...shared.pinTogglers].at(-1);
  if (toggle) return toggle(key);
  if (key === null) return;
  shared.pendingPin = key;
  openScreen({ screenId: PIN_SCREEN, params: { workspaceId: workspace.id } });
}

/**
 * Lets the pin action save through this component while it is mounted. Only for a component that
 * keeps rendering: Paseo keeps a hidden tab mounted without updating it, so a composer pill there
 * would save over an old revision and fail.
 */
export function usePinAction({ status, toggle }: Pins) {
  const toast = useToast();
  const latestToast = useRef(toast);
  latestToast.current = toast;
  useEffect(() => {
    if (status === "loading") return;
    const run = (key: string | null) => {
      if (key === null) latestToast.current.error("Open a chat or terminal to pin it.");
      else void toggle(key, true);
    };
    shared.pinTogglers.add(run);
    return () => void shared.pinTogglers.delete(run);
  }, [status, toggle]);
}

/** Saves the pending pin and returns to the workspace, for when the sidebar item is not mounted. */
export function PinScreen({ theme, params, host, navigation }: PluginScreenProps) {
  const { status, toggle } = usePinStore();
  const { workspaceId } = params;
  useEffect(() => {
    if (status === "loading") return;
    // Taken once, so coming back to this screen does not undo the pin.
    const key = shared.pendingPin;
    shared.pendingPin = null;
    void (key ? toggle(key, true) : Promise.resolve()).then(() => {
      if (workspaceId) navigation?.openWorkspace({ workspaceId, serverId: host.id });
    });
    // Runs once the pins are read; the save itself changes neither.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface0 }}>
      <Text style={{ color: theme.colors.foregroundMuted }}>Saving the pin…</Text>
    </View>
  );
}
