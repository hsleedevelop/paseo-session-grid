import {
  useAgents,
  useSettings,
  useTerminals,
  type PluginComposerPillItemProps,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, Icon, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { useCallback } from "react";
import { PINNED_SESSIONS } from "../shared/preferences";
import { usePinStore } from "./pins";
import { agentPinKey, terminalPinKey } from "./pins-model";

/** Above a chat's composer: shows whether the chat is pinned, and pins or unpins it. */
export function PinPill({ agentId, host, theme }: PluginComposerPillItemProps) {
  const pins = usePinStore();
  const { accent } = theme.colors;
  const PinnedIcon = useCallback(({ size }: { size?: number }) => <Icon name="Pin" size={size} color={accent} />, [accent]);
  if (pins.status === "loading") return null;
  const key = agentPinKey(host.id, agentId);
  const pinned = pins.keys.includes(key);
  return (
    <ComposerPill
      icon={pinned ? PinnedIcon : "Pin"}
      label={pinned ? "Pinned" : "Pin"}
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
  return <WorkspaceRowBadge icon="Pin" label={String(count)} accessibilityLabel={`${count} pinned session${count === 1 ? "" : "s"}`} />;
}
