import { getPaseoClient, type TerminalRef } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";

const TAIL_LINES = 10;
const POLL_MS = 1_000;

export interface TerminalTail {
  lines: string[];
  error: string | null;
  /** When the captured screen last changed after the first capture; 0 until then. */
  changedAt: number;
}

/**
 * The last lines of one terminal. Plugins have no terminal output stream in Paseo 0.19.1, so this
 * polls `capture` while `active`. Swap this hook when a stream API ships.
 */
export function useTerminalTail(terminal: TerminalRef, active: boolean): TerminalTail {
  const [state, setState] = useState<TerminalTail>({ lines: [], error: null, changedAt: 0 });

  useEffect(() => {
    if (!active) return;
    const handle = getPaseoClient(terminal.hostId).terminals.ref(terminal.id);
    let disposed = false;
    let inFlight = false;

    const poll = () => {
      if (inFlight) return; // a slow host skips ticks instead of queueing them
      inFlight = true;
      handle
        .capture({ start: -TAIL_LINES, stripAnsi: true })
        .then((result) => {
          if (disposed) return;
          setState((previous) =>
            previous.error === null && previous.lines.join("\n") === result.lines.join("\n")
              ? previous
              : {
                  lines: result.lines,
                  error: null,
                  changedAt: previous.lines.length > 0 ? Date.now() : previous.changedAt,
                },
          );
        })
        .catch((error: unknown) => {
          if (!disposed) setState((previous) => ({ ...previous, error: String(error) }));
        })
        .finally(() => {
          inFlight = false;
        });
    };

    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [terminal.hostId, terminal.id, active]);

  return state;
}
