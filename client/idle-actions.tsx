import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, useRpc, type AgentRef, type TerminalRef } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { deleteAgentRpc } from "../shared/agent-actions";
import { withAlpha } from "./palette";

interface ConfirmActionProps {
  theme: PluginTheme;
  icon: string;
  label: string;
  /** Red button and confirm when true. */
  danger?: boolean;
  title: string;
  body: string;
  done: string;
  run: () => Promise<void>;
}

/** A small card button that asks for confirmation in a modal before it runs. */
function ConfirmAction({ theme, icon, label, danger, title, body, done, run }: ConfirmActionProps) {
  const { colors } = theme;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const color = danger ? colors.statusDanger : colors.foregroundMuted;

  const confirm = async () => {
    setBusy(true);
    try {
      await run();
      toast.show(done);
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: 6,
          borderWidth: 1,
          borderColor: withAlpha(color, 0.5),
          backgroundColor: pressed || hovered ? withAlpha(color, 0.16) : "transparent",
        })}
      >
        <Icon name={icon} size={12} color={color} />
        <Text style={{ color, fontSize: 11 }}>{label}</Text>
      </Pressable>
      <Modal
        title={title}
        open={open}
        onOpenChange={(next) => {
          if (!next && !busy) setOpen(false);
        }}
      >
        <Modal.Content>
          <Text style={{ color: colors.foreground, fontSize: 14, lineHeight: 20 }}>{body}</Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => setOpen(false)}
              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
            >
              <Text style={{ color: colors.foreground }}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void confirm()}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 8,
                backgroundColor: danger ? colors.statusDanger : colors.accent,
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text style={{ color: danger ? "#FFFFFF" : colors.accentForeground, fontWeight: "600" }}>
                {busy ? "Working…" : label}
              </Text>
            </Pressable>
          </View>
        </Modal.Content>
      </Modal>
    </>
  );
}

/**
 * Archive and delete for an idle chat card. Delete runs the Paseo CLI on the plugin's own host, so
 * it is offered only for that host's agents; remote agents get Archive only (decided 2026-12-05).
 */
export function IdleActions({ agent, theme, canDelete }: { agent: AgentRef; theme: PluginTheme; canDelete: boolean }) {
  const deleteAgent = useRpc(deleteAgentRpc);
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      <ConfirmAction
        theme={theme}
        icon="Archive"
        label="Archive"
        title="Archive this session?"
        body="The agent leaves the grid and the sidebar. Archived agents can be restored from Paseo's history."
        done="Session archived"
        run={async () => {
          await getPaseoClient(agent.hostId).agents.ref(agent.id).archive();
        }}
      />
      {canDelete ? (
        <ConfirmAction
          theme={theme}
          icon="Trash2"
          label="Delete"
          danger
          title="Delete this session?"
          body="The agent and its conversation are deleted for good. This cannot be undone."
          done="Session deleted"
          run={async () => {
            const result = await deleteAgent({ agentId: agent.id });
            if (!result.ok) throw new Error(result.error ?? "Delete failed.");
          }}
        />
      ) : null}
    </View>
  );
}

/** Close for a terminal card: kills the terminal's process on its host, local or remote. */
export function TerminalCloseAction({ terminal, theme, title }: { terminal: TerminalRef; theme: PluginTheme; title: string }) {
  return (
    <ConfirmAction
      theme={theme}
      icon="X"
      label="Close"
      danger
      title="Close this terminal?"
      body={`"${title}" and everything running in it stop now. Unsaved work in that shell is lost.`}
      done="Terminal closed"
      run={async () => {
        await getPaseoClient(terminal.hostId).terminals.ref(terminal.id).kill();
      }}
    />
  );
}
