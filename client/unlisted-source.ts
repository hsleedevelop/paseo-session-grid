import type { RpcOutput } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { unlistedSessionsRpc } from "../shared/unlisted";
import { shared } from "./shared-state";

type UnlistedSession = RpcOutput<typeof unlistedSessionsRpc>["sessions"][number];

/**
 * One host's sessions that Paseo's list leaves out. A plugin can only ask its own host, so every
 * host's copy of the plugin adds a source and the screen, which runs in one copy, reads them all.
 */
export interface UnlistedSource {
  hostId(): string | null;
  read(): Promise<readonly UnlistedSession[]>;
}

/** The daemon may be busy; the list Paseo gave must not wait for this. */
const READ_TIMEOUT_MS = 5_000;

export function addUnlistedSource(client: PluginClientContext): () => void {
  /** Stays when a later read fails, so the sessions do not come and go. */
  let last: readonly UnlistedSession[] = [];
  const source: UnlistedSource = {
    hostId() {
      try {
        return client.paseo.agents.ref("host").address.serverId;
      } catch {
        // Not connected yet.
        return null;
      }
    },
    async read() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = client.rpc(unlistedSessionsRpc, {}).then(({ sessions }) => (last = sessions));
      const timeout = new Promise<typeof last>((resolve) => (timer = setTimeout(() => resolve(last), READ_TIMEOUT_MS)));
      try {
        return await Promise.race([answer, timeout]);
      } catch {
        return last;
      } finally {
        clearTimeout(timer);
      }
    },
  };
  shared.unlisted.add(source);
  return () => void shared.unlisted.delete(source);
}

/** Empty for a host without this version of the plugin. */
export async function readUnlisted(hostId: string): Promise<readonly UnlistedSession[]> {
  const source = [...shared.unlisted].find((candidate) => candidate.hostId() === hostId);
  return source ? source.read() : [];
}
