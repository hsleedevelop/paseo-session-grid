import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, useWorkspace, type AgentRef, type PluginScreenProps } from "@getpaseo/plugin/client";
import { ProviderIcon } from "@getpaseo/plugin/client/ui";
import { agentStatusFilter, clockTime, elapsed, STATUS_LABEL, type Density } from "./filters";
import { projectColor, providerColor, statusColor } from "./palette";
import type { CacheLeft } from "./cache-model";
import { CacheLabel } from "./session-parts";
import { agentPinKey } from "./pins-model";
import { PinButton } from "./pins";
import { StatusRing, TileFrame, type Banner, type BodyLine, type Meta, type Pill } from "./tile";
import { capitalize, modelLabel } from "./tool-detail";
import { AnswerActions, type OpenRequest } from "./answer-actions";
import { IdleActions } from "./idle-actions";
import { useAgentTail, type TailLine } from "./use-agent-tail";
import { liveKey, type AgentLive, type AgentLiveMap } from "./use-host-agents";
import { RevealAction } from "./reveal-action";
import { workspaceProject } from "./workspace-project";

const BODY_LINES: Record<Density, number> = { simple: 0, standard: 3, detailed: 6 };

function bodyLines(lines: readonly TailLine[], density: Density): BodyLine[] {
  const out: BodyLine[] = [];
  // Standard folds each run of tool calls and thinking into one line, like a work card.
  let fold: { key: string; steps: number; last: string | null } | null = null;
  const closeFold = () => {
    if (!fold) return;
    const text =
      fold.steps === 0
        ? "⚙ Thinking…"
        : `⚙ ${fold.steps} step${fold.steps === 1 ? "" : "s"}${fold.last ? ` · ${fold.last}` : ""}`;
    out.push({ key: fold.key, text, tone: "muted" });
    fold = null;
  };
  for (const line of lines) {
    if (line.kind === "tool" || line.kind === "thinking") {
      if (density === "detailed") out.push({ key: line.key, text: line.text, tone: "muted" });
      else {
        fold ??= { key: `fold-${line.key}`, steps: 0, last: null };
        if (line.kind === "tool") {
          fold.steps += 1;
          fold.last = line.text.replace(/^\S+\s/, "");
        }
      }
      continue;
    }
    closeFold();
    if (line.kind === "user") out.push({ key: line.key, text: `› ${line.text}`, tone: "muted" });
    else if (line.kind === "assistant") out.push({ key: line.key, text: line.text, tone: "normal" });
    else out.push({ key: line.key, text: `✗ ${line.text}`, tone: "danger" });
  }
  closeFold();
  return out.slice(-BODY_LINES[density]);
}

/** Labels Paseo sets for its own bookkeeping; not useful on a card. */
const isInternalLabel = (label: string) => label.startsWith("paseo.");

/** Silent for too long, with nothing known to be working or waiting behind it. */
function stalled(live: AgentLive, backgroundWork: number, minutes: number): boolean {
  return minutes > 0 && live.subagents.length === 0 && backgroundWork === 0 && live.silentMs >= minutes * 60_000;
}

export function AgentTile(props: {
  agent: AgentRef;
  theme: PluginTheme;
  density: Density;
  active: boolean;
  hostLabel: string | null;
  now: number;
  live: AgentLiveMap;
  /** Prompt cache times by agent id. */
  caches: ReadonlyMap<string, CacheLeft>;
  /** Minutes without output before a running session is marked; 0 never marks it. */
  stallMinutes: number;
  /** Opens a request that the card cannot show whole. */
  onReview: (request: OpenRequest) => void;
  /** The plugin's own host: delete is offered only for its agents. */
  pluginHostId: string;
  navigation: PluginScreenProps["navigation"];
}) {
  const { agent, theme, density, navigation } = props;
  const snapshot = useAgent(agent);
  const workspace = useWorkspace(snapshot?.workspace ?? "", (w) => ({
    project: workspaceProject(w).title,
    projectName: w.project ? w.projectDisplayName : null,
    pinned: w.pinnedAt !== null,
    branch: w.branch,
    name: w.title ?? w.name,
    kind: w.kind,
  }));
  const tail = useAgentTail(agent, props.active && density !== "simple", snapshot?.status !== "closed");

  if (!snapshot) return null;
  const live = props.live.get(liveKey(agent.hostId, agent.id));
  const filter = agentStatusFilter(snapshot, props.live);
  const color = statusColor(theme, filter);
  const cache = props.caches.get(agent.id);
  const brand = providerColor(theme, snapshot.provider);

  const pills: Pill[] = [];
  if (density !== "simple") {
    const model = [snapshot.model ? modelLabel(snapshot.model) : null, snapshot.thinkingOptionId ? capitalize(snapshot.thinkingOptionId) : null]
      .filter(Boolean)
      .join(" · ");
    pills.push({
      key: "model",
      text: model || snapshot.provider,
      tint: brand,
      leading: <ProviderIcon provider={snapshot.provider} hostId={agent.hostId} size={12} color={brand} />,
    });
    if (workspace?.branch) pills.push({ key: "branch", icon: "GitBranch", text: workspace.branch, tint: theme.colors.accent });
    const subagents = live?.subagents ?? [];
    if (subagents.length > 0)
      pills.push({
        key: "subagents",
        icon: "Network",
        text: `${subagents.length} subagent${subagents.length === 1 ? "" : "s"}`,
        tint: theme.colors.accent,
      });
  }
  if (density === "detailed") {
    if (snapshot.currentModeId) pills.push({ key: "mode", icon: "ShieldCheck", text: snapshot.currentModeId });
    if (workspace?.kind === "worktree") pills.push({ key: "worktree", icon: "FolderGit2", text: "worktree" });
    if (snapshot.parentAgentId) pills.push({ key: "sub", icon: "CornerLeftUp", text: "subagent" });
    if (snapshot.backgroundWork.count > 0)
      pills.push({ key: "bg", icon: "Activity", text: `${snapshot.backgroundWork.count} background`, tint: theme.colors.statusWarning });
    for (const [label, value] of Object.entries(snapshot.labels)) {
      if (!isInternalLabel(label)) pills.push({ key: `label-${label}`, icon: "Tag", text: value ? `${label}: ${value}` : label });
    }
  }

  const pending = live?.pending ?? [];
  let banner: Banner | null = null;
  if (filter === "waiting") {
    const needsReply = Boolean(live?.awaitingReplySince) && pending.length === 0 && snapshot.attentionReason !== "permission";
    const since = elapsed(live?.attentionSince ?? null, props.now);
    banner = {
      text: `${needsReply ? "Awaiting reply" : pending[0]?.request.kind === "question" ? "Awaiting answer" : "Awaiting approval"}${pending.length > 1 ? ` (${pending.length})` : ""}${since ? ` · ${since}` : ""}`,
      tone: "warning",
      label: density === "simple" ? undefined : pending[0]?.name,
      detail: pending[0]?.target ?? null,
    };
  } else if (filter === "error" && density !== "simple") {
    banner = { text: "Error", tone: "danger" };
  } else if (filter === "running" && live && stalled(live, snapshot.backgroundWork.count, props.stallMinutes)) {
    // A long build is silent too, so name the tool that is still running.
    const last = tail.lines[tail.lines.length - 1];
    const tool = last?.kind === "tool" && last.text.startsWith("… ") ? last.text.slice(2) : null;
    banner = {
      text: `No output for ${Math.floor(live.silentMs / 60_000)}m`,
      tone: "warning",
      label: density !== "simple" && tool ? "Running" : undefined,
      detail: tool,
    };
  }

  const meta: Meta[] = [];
  if (density !== "simple") {
    meta.push({ key: "clock", icon: "Clock", text: clockTime(snapshot.lastActivityAt) });
    if (filter === "running" && live?.turnStartedAt)
      meta.push({ key: "turn", icon: "Hourglass", text: elapsed(live.turnStartedAt, props.now) });
  }

  // While an approval is pending the request is the content that matters; Detailed keeps both.
  const showBody = density === "detailed" || (density === "standard" && filter !== "waiting");
  const body: BodyLine[] = !showBody
    ? []
    : tail.error && tail.lines.length === 0
      ? [{ key: "error", text: tail.error, tone: "danger" }]
      : bodyLines(tail.lines, density);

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
      kindIcon="MessageCircle"
      actions={
        <>
          <PinButton theme={theme} pinKey={agentPinKey(agent.hostId, agent.id)} title={snapshot.title ?? snapshot.provider} />
          {workspace ? (
            <RevealAction
              theme={theme}
              target={{
                hostId: agent.hostId,
                workspaceId: snapshot.workspace.id,
                projectName: workspace.projectName,
                pinned: workspace.pinned,
              }}
            />
          ) : null}
          {pending[0] ? <AnswerActions key={pending[0].id} agent={agent} pending={pending[0]} theme={theme} inline={density !== "simple"} onReview={props.onReview} /> : null}
          {filter === "idle" && density !== "simple" ? (
            <IdleActions agent={agent} theme={theme} canDelete={agent.hostId === props.pluginHostId} />
          ) : null}
        </>
      }
      statusIcon={
        <StatusRing
          color={color}
          filled={filter === "running" || filter === "finished"}
          motion={filter === "running" ? "spin" : filter === "waiting" ? "pulse" : null}
        />
      }
      status={{ text: STATUS_LABEL[filter], color }}
      title={snapshot.title ?? workspace?.name ?? snapshot.provider}
      pills={pills}
      banner={banner}
      meta={meta}
      // In every density: a list sorted by cache time has to show it.
      footnote={cache ? <CacheLabel theme={theme} cache={cache} /> : null}
      body={body}
      mono={false}
      highlight={filter === "waiting" || filter === "error" ? color : null}
      accessibilityLabel={`Open agent ${snapshot.title ?? snapshot.provider}, ${filter}${cache ? `, prompt cache ${cache.text} left` : ""}`}
      onPress={
        navigation
          ? // No focusHost: it narrows the sidebar to one host and clears its filters.
            () => navigation.openAgent({ agentId: agent.id, serverId: agent.hostId })
          : undefined
      }
    />
  );
}
