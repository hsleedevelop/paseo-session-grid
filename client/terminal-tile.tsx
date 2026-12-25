import type { PluginTheme } from "@getpaseo/plugin";
import {
  usePaseo,
  useTerminal,
  useWorkspace,
  type PluginScreenProps,
  type TerminalRef,
} from "@getpaseo/plugin/client";
import { clockTime, type Density } from "./filters";
import { projectColor, statusColor } from "./palette";
import { TerminalCloseAction } from "./idle-actions";
import { terminalPinKey } from "./pins-model";
import { PinButton } from "./pins";
import { StatusRing, TileFrame, type Meta, type Pill } from "./tile";
import { useEffect } from "react";
import { clearTerminalAttention, terminalKey, useTerminalAttention } from "./use-terminal-attention";
import { isAgentTerminal, looksLikeClaude, markAgentTerminal, reportScreenState, screenState } from "./terminal-screen-state";
import { providerColor } from "./palette";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useTerminalTail } from "./use-terminal-tail";
import { RevealAction } from "./reveal-action";
import { workspaceProject } from "./workspace-project";

/** Redraws right after the hook fires are not new work. */
const OUTPUT_GRACE_MS = 1_500;

const STATE_LABEL = { waiting: "Waiting", running: "Running", finished: "Finished", terminal: "Terminal" } as const;

const BODY_LINES: Record<Density, number> = { simple: 0, standard: 6, detailed: 10 };

export function TerminalTile(props: {
  terminal: TerminalRef;
  theme: PluginTheme;
  density: Density;
  active: boolean;
  hostLabel: string | null;
  navigation: PluginScreenProps["navigation"];
}) {
  const { terminal, theme, density, navigation } = props;
  const { colors } = theme;
  const paseo = usePaseo();
  const snapshot = useTerminal(terminal);
  const workspace = useWorkspace(snapshot?.workspace ?? "", (w) => ({
    project: workspaceProject(w).title,
    projectName: w.project ? w.projectDisplayName : null,
    pinned: w.pinnedAt !== null,
    branch: w.branch,
    name: w.title ?? w.name,
    kind: w.kind,
  }));
  // Polled in every density: the status heuristic reads the screen even when the body is hidden.
  const tail = useTerminalTail(terminal, props.active);
  const attention = useTerminalAttention([terminal.hostId]).get(terminalKey(terminal.hostId, terminal.id)) ?? null;

  // The hooks report "needs input" and "finished" but not "working again"; new output means working.
  useEffect(() => {
    if (attention && tail.changedAt > attention.at + OUTPUT_GRACE_MS) {
      clearTerminalAttention(terminal.hostId, terminal.id, tail.changedAt - OUTPUT_GRACE_MS);
    }
  }, [attention, tail.changedAt, terminal.hostId, terminal.id]);

  if (!snapshot) return null;
  // Hook events win; the screen heuristic fills in what the hooks do not report.
  const fromScreen = screenState(tail.lines);
  const polled = tail.lines.length > 0;
  useEffect(() => {
    // Only a card that has read the screen reports; an unread card keeps the last known state.
    if (polled) reportScreenState(terminal.key, fromScreen);
  }, [polled, fromScreen, terminal.key]);
  // A terminal is an agent terminal once its hooks fired or its screen showed Claude Code.
  const claudeOnScreen = looksLikeClaude(tail.lines);
  useEffect(() => {
    if (claudeOnScreen || attention) markAgentTerminal(terminal.key);
  }, [claudeOnScreen, attention, terminal.key]);
  const agentTerminal = claudeOnScreen || attention !== null || isAgentTerminal(terminal.key);
  const state =
    attention?.reason === "needs_input"
      ? "waiting"
      : attention?.reason === "finished"
        ? "finished"
        : (fromScreen ?? "terminal");

  const pills: Pill[] = [];
  if (agentTerminal)
    pills.push({
      key: "agent",
      icon: "Bot",
      text: "Claude · terminal",
      tint: providerColor(theme, "claude"),
    });
  if (density !== "simple" && workspace?.branch)
    pills.push({ key: "branch", icon: "GitBranch", text: workspace.branch, tint: colors.accent });
  if (density === "detailed") {
    if (snapshot.isScript) pills.push({ key: "script", icon: "Play", text: "script" });
    if (workspace?.kind === "worktree") pills.push({ key: "worktree", icon: "FolderGit2", text: "worktree" });
  }
  const meta: Meta[] =
    density === "detailed" && snapshot.createdAt ? [{ key: "opened", icon: "Clock", text: `opened ${clockTime(snapshot.createdAt)}` }] : [];

  // Trailing blank rows are the empty part of the screen below the prompt.
  const lines = [...tail.lines];
  while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") lines.pop();
  const body = tail.error
    ? [{ key: "error", text: tail.error, tone: "danger" as const }]
    : lines.slice(-BODY_LINES[density]).map((text, index) => ({ key: `l${index}`, text, tone: "normal" as const }));

  return (
    <TileFrame
      theme={theme}
      density={density}
      breadcrumb={
        density === "simple" || !workspace
          ? null
          : { project: workspace.project, workspace: workspace.name, color: projectColor(workspace.project) }
      }
      hostLabel={props.hostLabel}
      kindIcon="SquareTerminal"
      kindNode={
        agentTerminal ? (
          <Icon name="Bot" size={14} color={providerColor(theme, "claude")} />
        ) : undefined
      }
      actions={
        <>
          <PinButton theme={theme} pinKey={terminalPinKey(terminal.hostId, terminal.id)} title={snapshot.title} />
          {workspace ? (
            <RevealAction
              theme={theme}
              target={{
                hostId: terminal.hostId,
                workspaceId: snapshot.workspace.id,
                projectName: workspace.projectName,
                pinned: workspace.pinned,
              }}
            />
          ) : null}
          {density === "simple" ? null : <TerminalCloseAction terminal={terminal} theme={theme} title={snapshot.title} />}
        </>
      }
      statusIcon={
        <StatusRing
          color={state === "terminal" ? colors.foregroundMuted : statusColor(theme, state)}
          filled={state === "running" || state === "finished"}
          motion={state === "running" ? "spin" : state === "waiting" ? "pulse" : null}
        />
      }
      // No badge without a status: the icon already says it is a terminal.
      status={state === "terminal" ? null : { text: STATE_LABEL[state], color: statusColor(theme, state) }}
      title={snapshot.title}
      pills={pills}
      banner={null}
      meta={meta}
      body={density === "simple" ? [] : body}
      mono
      highlight={state === "waiting" ? statusColor(theme, "waiting") : null}
      accessibilityLabel={`Open terminal ${snapshot.title}`}
      onPress={
        navigation
          ? () => {
              navigation.openWorkspace({ workspaceId: snapshot.workspace.id, serverId: terminal.hostId });
              paseo.terminals.ref(terminal).focus();
            }
          : undefined
      }
    />
  );
}
