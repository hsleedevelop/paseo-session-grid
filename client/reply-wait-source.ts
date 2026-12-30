import type { PluginClientContext } from "@getpaseo/plugin/client";
import { replyWaitsSubscription } from "../shared/reply-waits.ts";
import { shared } from "./shared-state.ts";

/**
 * One host's sessions whose last reply needs an answer, as judged on that host. A plugin can only
 * ask its own host, so every host's copy of the plugin adds a source.
 */
export interface ReplyWaitSource {
  hostId(): string | null;
  /** When each reply was written, by agent id. */
  waits: ReadonlyMap<string, string>;
}

const RETRY_MS = 10_000;

export function addReplyWaitSource(client: PluginClientContext): () => void {
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let release = () => {};
  const source: ReplyWaitSource = {
    hostId() {
      try {
        return client.paseo.agents.ref("host").address.serverId;
      } catch {
        // Not connected yet.
        return null;
      }
    },
    waits: new Map(),
  };
  // Always open, as the sidebar counts waiting sessions too. The next poll of the host reads the change.
  const open = () => {
    const again = () => {
      if (stopped) return;
      clearTimeout(retry);
      retry = setTimeout(open, RETRY_MS);
    };
    const handle = client.subscribe(
      replyWaitsSubscription,
      {},
      ({ waits }) => {
        source.waits = new Map(waits.map(({ id, at }) => [id, at]));
      },
      { onClosed: again },
    );
    release = () => void handle.release().catch(() => {});
    handle.ready.catch(again);
  };
  shared.replyWaits.add(source);
  open();
  return () => {
    stopped = true;
    clearTimeout(retry);
    shared.replyWaits.delete(source);
    release();
  };
}

/** Since when a session has waited for an answer to its last reply. A later message is the answer. */
export function replyWaitSince(hostId: string, agent: { id: string; lastUserMessageAt: string | null }): string | null {
  const source = [...shared.replyWaits].find((candidate) => candidate.hostId() === hostId);
  const at = source?.waits.get(agent.id);
  if (!at || (agent.lastUserMessageAt && Date.parse(agent.lastUserMessageAt) > Date.parse(at))) return null;
  return at;
}
