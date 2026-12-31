import { getPaseoClient, type AgentRef, type PluginPaseoApi } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { toolTarget } from "./tool-detail";

type TimelineHandle = ReturnType<PluginPaseoApi["agents"]["ref"]>["timeline"];
type TimelineItem = Awaited<ReturnType<TimelineHandle["refetch"]>>["entries"][number]["item"];
type TimelineEvent = Parameters<Parameters<TimelineHandle["subscribe"]>[0]>[0];

export type TailLineKind = "user" | "assistant" | "thinking" | "tool" | "error";

export interface TailLine {
  key: string;
  kind: TailLineKind;
  text: string;
  messageId?: string;
}

const KEEP_LINES = 20;
const FLUSH_MS = 100;

let lineCounter = 0;
const nextKey = (prefix: string) => `${prefix}-${++lineCounter}`;

function toolText(item: Extract<TimelineItem, { type: "tool_call" }>): string {
  const mark = item.status === "completed" ? "✓" : item.status === "failed" ? "✗" : item.status === "canceled" ? "–" : "…";
  const target = toolTarget(item.detail);
  return `${mark} ${item.name}${target ? ` · ${target}` : ""}`;
}

/**
 * Applies one timeline item the way the Paseo app does: assistant and reasoning items are text
 * chunks appended to the open message, and tool calls are replaced in place by callId.
 */
function applyItem(lines: TailLine[], item: TimelineItem): TailLine[] {
  const last = lines[lines.length - 1];
  switch (item.type) {
    case "user_message":
      return [...lines, { key: nextKey("user"), kind: "user", text: item.text }];
    case "assistant_message": {
      const continues =
        last?.kind === "assistant" && (item.messageId === undefined || last.messageId === item.messageId);
      if (continues) return [...lines.slice(0, -1), { ...last, text: last.text + item.text }];
      if (!item.text.trim()) return lines;
      return [...lines, { key: nextKey("assistant"), kind: "assistant", text: item.text, messageId: item.messageId }];
    }
    case "reasoning":
      if (last?.kind === "thinking") return lines;
      return [...lines, { key: nextKey("thinking"), kind: "thinking", text: "Thinking…" }];
    case "tool_call": {
      const key = `tool-${item.callId}`;
      const index = lines.findIndex((line) => line.key === key);
      const line: TailLine = { key, kind: "tool", text: toolText(item) };
      if (index === -1) return [...lines, line];
      return [...lines.slice(0, index), line, ...lines.slice(index + 1)];
    }
    case "error":
      return [...lines, { key: nextKey("error"), kind: "error", text: item.message }];
    default:
      return lines;
  }
}

function applyItems(items: readonly TimelineItem[]): TailLine[] {
  return items.reduce<TailLine[]>(applyItem, []).slice(-KEEP_LINES);
}

/**
 * The last timeline lines of one agent. Fetches while `active` and streams live sessions only.
 */
export function useAgentTail(agent: Pick<AgentRef, "hostId" | "id">, active: boolean, stream: boolean): { lines: TailLine[]; error: string | null } {
  const [state, setState] = useState<{ lines: TailLine[]; error: string | null }>({ lines: [], error: null });

  useEffect(() => {
    if (!active) return;
    const timeline = getPaseoClient(agent.hostId).agents.ref(agent.id).timeline;
    let disposed = false;
    let pending: TimelineItem[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const loadTail = () =>
      timeline
        .refetch({ direction: "tail", limit: KEEP_LINES })
        .then((page) => {
          if (disposed) return;
          pending = [];
          setState({ lines: applyItems(page.entries.map((entry) => entry.item)), error: null });
        })
        .catch((error: unknown) => {
          if (!disposed) setState((previous) => ({ ...previous, error: String(error) }));
        });

    // Streaming sends many small chunks; batch them so a busy agent re-renders at most every 100ms.
    const flush = () => {
      flushTimer = null;
      const items = pending;
      pending = [];
      if (disposed || items.length === 0) return;
      setState((previous) => ({ lines: items.reduce(applyItem, previous.lines).slice(-KEEP_LINES), error: null }));
    };

    const onEvent = (event: TimelineEvent) => {
      const inner = event.event;
      if (inner.type === "timeline") {
        pending.push(inner.item);
        flushTimer ??= setTimeout(flush, FLUSH_MS);
      } else if (inner.type === "replacement" || inner.type === "rewind" || inner.type === "subscription_restored") {
        // History changed or may have gaps; reload the tail instead of patching it.
        void loadTail();
      }
    };

    void loadTail();
    const unsubscribe = stream ? timeline.subscribe(onEvent) : undefined;
    return () => {
      disposed = true;
      if (flushTimer) clearTimeout(flushTimer);
      unsubscribe?.();
    };
  }, [agent.hostId, agent.id, active, stream]);

  return state;
}
