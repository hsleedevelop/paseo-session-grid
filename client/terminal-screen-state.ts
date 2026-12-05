import { useEffect, useState } from "react";

/*
 * Best-effort status of an agent CLI from its visible screen, for when Paseo's hooks say nothing:
 * Claude Code's choice and approval menus are not reported as "needs input" by the daemon, and
 * agents started before the hooks were turned on report nothing. Matches Claude Code's English UI
 * text; a CLI update that rewords these lines silently turns the heuristic off, not wrong.
 */
export type ScreenState = "waiting" | "running" | null;

const WAITING_PATTERNS = [
  /Enter to select.*Esc to cancel/i, // choice menus: questions, plan approval
  /Do you want to (proceed|make this edit|create|allow)/i, // tool approval prompts
];
const RUNNING_PATTERNS = [/esc to interrupt/i];
/** Prompts sit at the bottom of the screen; older lines may be scrollback. */
const SCAN_LINES = 8;

/*
 * The last screen state each terminal card read, kept after the card scrolls away so the status
 * sort does not reshuffle as cards come and go. Display and sorting only, never counts.
 */
const lastScreenStates = new Map<string, ScreenState>();
const screenListeners = new Set<() => void>();

export function reportScreenState(key: string, state: ScreenState) {
  if ((lastScreenStates.get(key) ?? null) === state) return;
  if (state === null) lastScreenStates.delete(key);
  else lastScreenStates.set(key, state);
  for (const listener of screenListeners) listener();
}

export function useScreenStates(): ReadonlyMap<string, ScreenState> {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    screenListeners.add(listener);
    return () => {
      screenListeners.delete(listener);
    };
  }, []);
  return lastScreenStates;
}

/* Screens that show an agent CLI: Claude Code's status and menu lines. */
const CLAUDE_PATTERNS = [/shift\+tab to cycle/i, /esc to interrupt/i, /\? for shortcuts/i, /Enter to select.*Esc to cancel/i];
const agentTerminals = new Set<string>();

/** Marks a terminal as running an agent; sticky for the app session. */
export function markAgentTerminal(key: string) {
  if (agentTerminals.has(key)) return;
  agentTerminals.add(key);
  for (const listener of screenListeners) listener();
}

export function isAgentTerminal(key: string): boolean {
  return agentTerminals.has(key);
}

export function looksLikeClaude(lines: readonly string[]): boolean {
  const text = lines.join("\n");
  return CLAUDE_PATTERNS.some((pattern) => pattern.test(text));
}

export function screenState(lines: readonly string[]): ScreenState {
  const bottom = lines.slice(-SCAN_LINES).join("\n");
  if (WAITING_PATTERNS.some((pattern) => pattern.test(bottom))) return "waiting";
  if (RUNNING_PATTERNS.some((pattern) => pattern.test(bottom))) return "running";
  return null;
}
