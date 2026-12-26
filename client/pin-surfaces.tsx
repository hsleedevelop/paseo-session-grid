import {
  useAgents,
  useSettings,
  useTerminals,
  type PluginComposerPillItemProps,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { useCallback } from "react";
import { View } from "react-native";
import { PINNED_SESSIONS } from "../shared/preferences";
import { usePinStore } from "./pins";
import { agentPinKey, terminalPinKey } from "./pins-model";

/** Lucide's pin, filled: the button has no text, so the shape says it is pinned and not only the color. */
const FILLED_PIN = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
};
/** Paseo's plugin theme has no blue. This one reads on its light and dark sidebars. */
const BADGE_BORDER = "#3B82F6";

/** Above a chat's composer: shows whether the chat is pinned, and pins or unpins it. */
export function PinPill({ agentId, host, theme }: PluginComposerPillItemProps) {
  const pins = usePinStore();
  const { accent } = theme.colors;
  const PinnedIcon = useCallback(({ size }: { size?: number }) => <Icon icon={FILLED_PIN} size={size} color={accent} />, [accent]);
  if (pins.status === "loading") return null;
  const key = agentPinKey(host.id, agentId);
  const pinned = pins.keys.includes(key);
  return (
    <ComposerPill
      icon={pinned ? PinnedIcon : "Pin"}
      // Paseo draws an empty label as an icon-only pill; `title` still names it.
      label=""
      title={pinned ? "Remove from the pinboard" : "Pin to the pinboard"}
      onPress={() => void pins.toggle(key)}
    />
  );
}

/** Under a workspace's title in the sidebar: how many of its sessions are pinned. */
export function PinBadge({ workspaceId, host }: PluginWorkspaceRowBadgeItemProps) {
  const settings = useSettings(PINNED_SESSIONS);
  if (settings.status !== "ready") return null;
  const here = settings.values.keys.filter((key) => key.startsWith(`${host.id}/`));
  // Every row draws a badge, so rows read sessions only when this host has a pin.
  return here.length > 0 ? <PinCount hostId={host.id} workspaceId={workspaceId} pinned={new Set(here)} /> : null;
}

function PinCount({ hostId, workspaceId, pinned }: { hostId: string; workspaceId: string; pinned: ReadonlySet<string> }) {
  const agents = useAgents({
    hosts: [hostId],
    where: (agent) => agent.workspaceId === workspaceId && pinned.has(agentPinKey(hostId, agent.id)),
  });
  const terminals = useTerminals({
    hosts: [hostId],
    where: (terminal) => terminal.workspace.id === workspaceId && pinned.has(terminalPinKey(hostId, terminal.ref.id)),
  });
  const count = agents.length + terminals.length;
  if (count === 0) return null;
  return (
    // The negative margin keeps the border from making pinned rows taller.
    <View style={{ borderWidth: 1, borderColor: BADGE_BORDER, borderRadius: 5, paddingHorizontal: 4, marginVertical: -1 }}>
      <WorkspaceRowBadge icon="Pin" label={String(count)} accessibilityLabel={`${count} pinned session${count === 1 ? "" : "s"}`} />
    </View>
  );
}
