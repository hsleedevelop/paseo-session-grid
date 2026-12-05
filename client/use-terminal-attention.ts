import { getPaseoClient, type PluginWorkspaceLayout } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";

export type TerminalAttentionReason = "needs_input" | "finished";

export interface TerminalAttention {
  reason: TerminalAttentionReason;
  at: number;
}

export const terminalKey = (hostId: string, terminalId: string) => `${hostId}/${terminalId}`;

/*
 * Paseo's terminal agent hooks report when Claude Code, Codex or OpenCode inside a Paseo terminal
 * needs input or finishes. The daemon sends that as `terminal_attention_required`. It does not send
 * the "working" transition to clients, so a terminal leaves the attention state when its output
 * moves again (see clearTerminalAttention). One event subscription per host is shared by every
 * surface of this plugin instance.
 */
const attention = new Map<string, TerminalAttention>();
const listeners = new Set<() => void>();
const hostSubscriptions = new Map<string, { users: number; release: () => void }>();

/*
 * "Viewed" for a terminal: its tab gets focus in its workspace after the event, like opening an
 * agent clears its unread finish. Workspace layouts exist only for the plugin's own host, so remote
 * terminals keep the output-moved rule alone.
 */
let layoutSource: ((workspaceId: string) => PluginWorkspaceLayout) | null = null;
const viewWatchers = new Map<string, () => void>();

export function setWorkspaceLayoutSource(source: (workspaceId: string) => PluginWorkspaceLayout) {
  layoutSource = source;
}

function stopWatching(key: string) {
  viewWatchers.get(key)?.();
  viewWatchers.delete(key);
}

function watchForView(key: string, workspaceId: string, terminalId: string) {
  stopWatching(key);
  if (!layoutSource) return;
  try {
    const layout = layoutSource(workspaceId);
    const unsubscribe = layout.subscribe(() => {
      const state = layout.get();
      const tab = state.tabs.find((candidate) => candidate.id === state.focusedTabId);
      if (tab && Object.values(tab.params).includes(terminalId)) {
        attention.delete(key);
        stopWatching(key);
        emit();
      }
    });
    viewWatchers.set(key, unsubscribe);
  } catch {
    // Not a workspace of this host.
  }
}

function emit() {
  for (const listener of listeners) listener();
}

function retainHost(hostId: string): () => void {
  const existing = hostSubscriptions.get(hostId);
  if (existing) {
    existing.users += 1;
  } else {
    let release = () => {};
    try {
      const subscription = getPaseoClient(hostId).observeEvents(["terminal_attention_required"]);
      const stop = subscription.subscribe({
        snapshot() {},
        update(message) {
          if (message.type !== "terminal_attention_required") return;
          const key = terminalKey(hostId, message.payload.terminalId);
          attention.set(key, { reason: message.payload.reason, at: Date.now() });
          if (message.payload.workspaceId) watchForView(key, message.payload.workspaceId, message.payload.terminalId);
          emit();
        },
      });
      release = () => {
        stop();
        void subscription.release();
      };
    } catch {
      // A host without the event stream shows terminals without status.
    }
    hostSubscriptions.set(hostId, { users: 1, release });
  }
  return () => {
    const entry = hostSubscriptions.get(hostId);
    if (!entry) return;
    entry.users -= 1;
    if (entry.users === 0) {
      entry.release();
      hostSubscriptions.delete(hostId);
    }
  };
}

/** Output moved after the attention event: the agent is working again. */
export function clearTerminalAttention(hostId: string, terminalId: string, since: number) {
  const key = terminalKey(hostId, terminalId);
  const current = attention.get(key);
  if (current && current.at < since) {
    attention.delete(key);
    stopWatching(key);
    emit();
  }
}

/** A terminal's hook-reported status, in the grid's status vocabulary. */
export function terminalHookStatus(
  map: ReadonlyMap<string, TerminalAttention>,
  hostId: string,
  terminalId: string,
): "waiting" | "finished" | null {
  const reason = map.get(terminalKey(hostId, terminalId))?.reason;
  return reason === "needs_input" ? "waiting" : reason === "finished" ? "finished" : null;
}

/** Attention state per terminal key for the given hosts, live while mounted. */
export function useTerminalAttention(hostIds: readonly string[]): ReadonlyMap<string, TerminalAttention> {
  const [, setVersion] = useState(0);
  const hostKey = hostIds.join(",");

  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    listeners.add(listener);
    const releases = hostKey === "" ? [] : hostKey.split(",").map(retainHost);
    return () => {
      listeners.delete(listener);
      for (const release of releases) release();
    };
  }, [hostKey]);

  return attention;
}
