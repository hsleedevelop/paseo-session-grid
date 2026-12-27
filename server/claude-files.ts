import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const claudeConfigDir = () => process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");

export const isSessionId = (id: string) => /^[A-Za-z0-9-]+$/.test(id);

/** Claude Code names a project's folder after the directory the session started in, symlinks resolved. */
export async function transcriptPath(cwd: string, sessionId: string): Promise<string> {
  // A removed worktree has no real path anymore, but its transcripts stay.
  const directory = await realpath(cwd).catch(() => cwd);
  return join(claudeConfigDir(), "projects", directory.replace(/[^A-Za-z0-9]/g, "-"), `${sessionId}.jsonl`);
}
