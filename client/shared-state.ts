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
const store = globalThis as { [KEY]?: Partial<SharedState> };

/** Hosts can run different versions of the plugin, so fill in what an older copy did not create. */
function share(): SharedState {
  const state = (store[KEY] ??= {});
  state.cursor ??= null;
  state.replyChecks ??= new Map();
  state.requestsSeen ??= new Map();
  return state as SharedState;
}

export const shared = share();
