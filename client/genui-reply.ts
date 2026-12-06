// Recognize reply controls without evaluating the UI spec. Quoted text and comments are opaque.
const SPEC_TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[$\w]+|[^\s]/g;

function buttonSendsReply(tokens: readonly string[], open: number): boolean {
  let depth = 0;
  let hasAction = false;
  let send = false;
  for (let index = open + 1; index < tokens.length; index++) {
    const token = tokens[index];
    if (depth === 0 && token === ")") return !hasAction || send;
    if (depth === 0 && token === ",") {
      const next = tokens[index + 1];
      if (next === "variant" || next === "icon" || next === ")") return !hasAction || send;
      if (hasAction) return send;
      hasAction = true;
    }
    if (hasAction && token === "Send" && tokens[index + 1] === "(") send = true;
    if (token === "(" || token === "[" || token === "{") depth++;
    if (token === ")" || token === "]" || token === "}") depth--;
  }
  return false;
}

function specRequestsReply(spec: string): boolean {
  const tokens = (spec.match(SPEC_TOKEN) ?? []).filter((token) => !token.startsWith("//") && !token.startsWith("/*"));
  return tokens.some((token, index) => {
    if (tokens[index + 1] !== "(") return false;
    if (token === "Form" || token === "Plan" || token === "Decision") return true;
    return token === "Button" && buttonSendsReply(tokens, index + 1);
  });
}

function messageRequestsReply(text: string): boolean {
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const open = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)/.exec(lines[index]);
    if (!open) continue;
    const [, marker, language] = open;
    const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
    const start = index + 1;
    while (++index < lines.length && !closing.test(lines[index])) {
      // Skip the body of other fenced languages, including Markdown examples of a UI block.
    }
    if (index < lines.length && language.toLowerCase() === "ui" && specRequestsReply(lines.slice(start, index).join("\n"))) {
      return true;
    }
  }
  return false;
}

type ReplyTimelineEntry = {
  timestamp: string;
  turnId?: string;
  item: { type: string; text?: string; pluginId?: string; kind?: string; data?: unknown };
};

/** Projected timeline entries already merge streamed assistant chunks. */
export function latestGenUiReply(entries: readonly ReplyTimelineEntry[]): string | null {
  let turnId: string | undefined;
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    const { item } = entry;
    if (item.type === "user_message" || (turnId && entry.turnId && turnId !== entry.turnId)) break;
    turnId ??= entry.turnId;
    if (item.type === "assistant_message" && item.text && messageRequestsReply(item.text)) return entry.timestamp;
    if (item.type === "plugin" && item.pluginId === "genui" && item.kind === "genui-block") {
      const data = item.data as { language?: string; complete?: boolean; code?: string } | null | undefined;
      if (data?.language === "ui" && data.complete && typeof data.code === "string" && specRequestsReply(data.code)) {
        return entry.timestamp;
      }
    }
  }
  return null;
}
