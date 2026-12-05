/** The structural part of Paseo's ToolCallDetail this plugin reads. */
type DetailLike = { type: string } & Record<string, unknown>;

/** The one-line target of a tool call or permission: a command, path, query or URL. */
export function toolTarget(detail: DetailLike): string | null {
  for (const field of ["command", "filePath", "query", "url"]) {
    const value = detail[field];
    if (typeof value === "string" && value.trim()) return value.replace(/\s+/g, " ").trim();
  }
  return null;
}

/** "Opus 5.5" from "claude-opus-5-5"; other model IDs pass through. */
export function modelLabel(model: string): string {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(model);
  if (!match) return model;
  const [, family = "", major, minor] = match;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ""}`;
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
