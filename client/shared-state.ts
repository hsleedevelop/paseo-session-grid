import type { Expiring } from "./cache-model";
import type { ComposerSource } from "./composer-source";
import type { NoteSource } from "./note-source";
import type { PanoramaSource } from "./panorama-source";
import type { PinSource } from "./pin-source";
import type { ReplyWaitSource } from "./reply-wait-source";
import type { CleanupRequest } from "./todo-model";
import type { UnlistedSource } from "./unlisted-source";
import type { CacheSource } from "./use-cache-times";

/**
 * State shared by every copy of this plugin in the app. Each connected host loads its own copy, and
 * a shortcut runs in the copy of whichever host is active, so module state alone would restart the
 * queue each time a jump changes hosts.
 */
interface SharedState {
  /** The waiting session opened last, and since when it had been waiting. */
  cursor: { key: string; since: string } | null;
  /** The session "next expiring" opened last. */
  expiringCursor: Expiring | null;
  /** Owned by use-host-agents. */
  replyChecks: Map<string, unknown>;
  /** When each pending request was first seen, by host and then `agentId/requestId`. */
  requestsSeen: Map<string, Map<string, string>>;
  /** Mounted components that can save a pin for the pin action; null when no session has focus. Owned by pin-action.tsx. */
  pinTogglers: Set<(key: string | null) => void>;
  /** A pin the action could not hand to a mounted component, for its screen to save. */
  pendingPin: string | null;
  /** Each host's pins and the components that show them. `version` counts changes. Owned by pin-source.ts. */
  hostPins: { sources: Set<PinSource>; listeners: Set<() => void>; version: number };
  /** Each host's session notes and the components that show them. Owned by note-source.ts. */
  hostNotes: { sources: Set<NoteSource>; listeners: Set<() => void>; version: number };
  /** Each host's projects with their documents, and the components that show them. Owned by panorama-source.ts. */
  panoramas: { sources: Set<PanoramaSource>; listeners: Set<() => void>; version: number };
  /** Each host's way to its agents' composers. Owned by composer-source.ts. */
  composers: Set<ComposerSource>;
  /** Each host's prompt cache times and the open screens that show them. Owned by use-cache-times.ts. */
  cache: { sources: Set<CacheSource>; listeners: Set<() => void> };
  /** Each host's sessions missing from Paseo's list. Owned by unlisted-source.ts. */
  unlisted: Set<UnlistedSource>;
  /** Each host's sessions whose last reply needs an answer. Owned by reply-wait-source.ts. */
  replyWaits: Set<ReplyWaitSource>;
  /** Sessions being tidied up, by row key, so they stay so when the dashboard is opened again. Owned by dashboard-view.tsx. */
  cleanups: ReadonlyMap<string, CleanupRequest>;
}

const KEY = Symbol.for("paseo-session-grid.shared.v1");
const store = globalThis as { [KEY]?: Partial<SharedState> };

/** Hosts can run different versions of the plugin, so fill in what an older copy did not create. */
function share(): SharedState {
  const state = (store[KEY] ??= {});
  state.cursor ??= null;
  state.expiringCursor ??= null;
  state.replyChecks ??= new Map();
  state.requestsSeen ??= new Map();
  state.pinTogglers ??= new Set();
  state.pendingPin ??= null;
  state.hostPins ??= { sources: new Set(), listeners: new Set(), version: 0 };
  state.hostNotes ??= { sources: new Set(), listeners: new Set(), version: 0 };
  state.panoramas ??= { sources: new Set(), listeners: new Set(), version: 0 };
  state.composers ??= new Set();
  state.cache ??= { sources: new Set(), listeners: new Set() };
  state.unlisted ??= new Set();
  state.replyWaits ??= new Set();
  state.cleanups ??= new Map();
  return state as SharedState;
}

export const shared = share();
