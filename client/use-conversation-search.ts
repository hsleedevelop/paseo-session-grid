import { getPaseoClient, type AgentRef } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { matchesQuery } from "./filters";

const DEBOUNCE_MS = 400;
const MIN_QUERY = 2;
const TAIL_ITEMS = 200;
const CACHE_MS = 30_000;
const CONCURRENCY = 6;

/** Recent conversation text per agent key, shared by every grid on this client. */
const cache = new Map<string, { text: string; at: number }>();

async function conversationText(agent: AgentRef): Promise<string> {
  const cached = cache.get(agent.key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.text;
  const page = await getPaseoClient(agent.hostId)
    .agents.ref(agent.id)
    .timeline.refetch({ direction: "tail", limit: TAIL_ITEMS });
  const text = page.entries
    .map(({ item }) => (item.type === "user_message" || item.type === "assistant_message" ? item.text : ""))
    .filter(Boolean)
    .join("\n");
  cache.set(agent.key, { text, at: Date.now() });
  return text;
}

/**
 * Agents whose recent conversation (the last 200 timeline items) contains every word of the query.
 * Runs only for queries of two or more characters, after typing pauses.
 */
export function useConversationSearch(
  agents: readonly AgentRef[],
  query: string,
): { hits: ReadonlySet<string>; searching: boolean } {
  const [state, setState] = useState<{ hits: ReadonlySet<string>; searching: boolean }>({
    hits: new Set(),
    searching: false,
  });
  const trimmed = query.trim();
  const agentKeys = agents.map((agent) => agent.key).join(",");

  useEffect(() => {
    if (trimmed.length < MIN_QUERY) {
      setState({ hits: new Set(), searching: false });
      return;
    }
    let cancelled = false;
    setState((previous) => ({ ...previous, searching: true }));
    const timer = setTimeout(async () => {
      const hits = new Set<string>();
      const queue = [...agents];
      const worker = async () => {
        for (let agent = queue.shift(); agent && !cancelled; agent = queue.shift()) {
          try {
            if (matchesQuery(trimmed, [await conversationText(agent)])) hits.add(agent.key);
          } catch {
            // An agent whose timeline cannot be read simply does not match.
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      if (!cancelled) setState({ hits, searching: false });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // `agents` is read through agentKeys so a new array with the same agents does not restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, agentKeys]);

  return state;
}
