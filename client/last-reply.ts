import { getPaseoClient } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import type { SessionRow } from "./timeline-model";

/** What follows a last reply is a few tool calls and plugin rows; a turn without text can have many more. */
const PAGE = 40;
const MAX_PAGES = 5;
const PARALLEL_READS = 4;

let reading = 0;
const queue: (() => void)[] = [];

/** A few at a time, as the dashboard can show a hundred sessions at once. */
async function inTurn<T>(read: () => Promise<T>): Promise<T> {
  if (reading >= PARALLEL_READS) await new Promise<void>((resolve) => queue.push(resolve));
  else reading++;
  try {
    return await read();
  } finally {
    const next = queue.shift();
    // The next one takes this place over.
    if (next) next();
    else reading--;
  }
}

async function readLastReply(hostId: string, agentId: string): Promise<string | null> {
  const { timeline } = getPaseoClient(hostId).agents.ref(agentId);
  let page = await timeline.refetch({ direction: "tail", limit: PAGE });
  for (let count = 1; ; count++) {
    if (page.error) throw new Error(page.error);
    const reply = page.entries.findLast(({ item }) => item.type === "assistant_message" && item.text.trim() !== "");
    if (reply) return reply.timestamp;
    if (!page.hasOlder || !page.startCursor || count === MAX_PAGES) return null;
    page = await timeline.refetch({ direction: "before", cursor: page.startCursor, limit: PAGE });
  }
}

/**
 * When the session last replied, from its timeline: `updatedAt` and `lastActivityAt` also move when its
 * runtime stops, often an hour later. Null until it is read, while the session runs and without a reply.
 */
export function useLastReply({ key, hostId, agentId, updatedAt, state }: SessionRow): string | null {
  const running = state === "running";
  const { data } = useQuery({
    queryKey: ["last-reply", key, updatedAt],
    queryFn: () => inTurn(() => readLastReply(hostId, agentId)),
    enabled: !running,
    staleTime: Infinity,
    // Stopping the runtime moves `updatedAt` only; the time must not blink meanwhile.
    placeholderData: (previous: string | null | undefined) => previous,
  });
  return running ? null : (data ?? null);
}
