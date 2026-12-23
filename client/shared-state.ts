/**
 * State shared by every copy of this plugin in the app. Each connected host loads its own copy, and
 * a shortcut runs in the copy of whichever host is active, so module state alone would restart the
 * queue each time a jump changes hosts.
 */
interface SharedState {
  /** The waiting session opened last, and since when it had been waiting. */
  cursor: { key: string; since: string } | null;
  /** Owned by use-host-agents. */
  replyChecks: Map<string, unknown>;
  /** When each pending request was first seen, by host and then `agentId/requestId`. */
  requestsSeen: Map<string, Map<string, string>>;
}

const KEY = Symbol.for("paseo-session-grid.shared.v1");
const store = globalThis as { [KEY]?: SharedState };

export const shared: SharedState = (store[KEY] ??= { cursor: null, replyChecks: new Map(), requestsSeen: new Map() });
