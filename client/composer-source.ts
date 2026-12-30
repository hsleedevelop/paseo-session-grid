import type { PluginClientContext } from "@getpaseo/plugin/client";
import { shared } from "./shared-state";

/** Reaches the composers of one host's agents. A plugin can only reach its own host's, so every host's copy adds a source. */
export interface ComposerSource {
  hostId(): string | null;
  /** Puts the text in the agent's composer and brings it on screen. False when the agent has none. */
  fill(agentId: string, text: string): Promise<boolean>;
}

export function addComposerSource(client: PluginClientContext): () => void {
  const source: ComposerSource = {
    hostId() {
      try {
        return client.paseo.agents.ref("host").address.serverId;
      } catch {
        // Not connected yet.
        return null;
      }
    },
    async fill(agentId, text) {
      const [composer] = client.composers({ agentId });
      if (!composer) return false;
      // What the user had started to type there stays.
      const started = composer.prompt.trimEnd();
      const prompt = started === "" || started.endsWith(text) ? started || text : `${started}\n\n${text}`;
      composer.setPrompt(prompt);
      await composer.focus({ selection: { start: prompt.length, end: prompt.length } });
      return true;
    },
  };
  shared.composers.add(source);
  return () => void shared.composers.delete(source);
}

/** False when the host's copy of the plugin cannot do it, being older or away. */
export async function fillComposer(hostId: string, agentId: string, text: string): Promise<boolean> {
  const source = [...shared.composers].find((candidate) => candidate.hostId() === hostId);
  return source ? source.fill(agentId, text) : false;
}
