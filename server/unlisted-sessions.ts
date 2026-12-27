import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { readFile, rename, writeFile } from "node:fs/promises";

/**
 * Paseo's session list leaves out every session whose project was removed, although the session is
 * kept and can still be read by its ID (getpaseo/paseo#7946). This finds them again: IDs come from
 * what the plugin has seen before, the session itself from the daemon.
 */

type PaseoApi = PluginHandlerContext["paseo"];
type ListedEntry = Awaited<ReturnType<PaseoApi["agents"]["list"]>>["entries"][number];
type Agent = ListedEntry["agent"];

/** What a session's project was called while it still had one. */
export interface SavedProject {
  key: string;
  name: string;
  workspace: string | null;
}

export interface FoundSession {
  agent: Agent;
  project: SavedProject;
}

const PAGE_LIMIT = 200; // the daemon rejects larger pages
const MAX_PAGES = 100;
/** Reads at once, so a long history does not flood the daemon. */
const PARALLEL_READS = 16;

/** Every session the daemon lists, archived and background included. */
async function listAll(paseo: PaseoApi): Promise<ListedEntry[]> {
  const entries: ListedEntry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await paseo.agents.list({
      filter: { includeArchived: true, includeBackground: true },
      includeBackground: true,
      page: { limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
    });
    entries.push(...result.entries);
    if (!result.pageInfo.hasMore || !result.pageInfo.nextCursor) break;
    cursor = result.pageInfo.nextCursor;
  }
  return entries;
}

const folderName = (cwd: string) => cwd.split("/").filter(Boolean).pop() ?? cwd;

/** `file` keeps the project of every session seen, because the daemon forgets it with the project. */
export function createSessionFinder(file: string) {
  let projects = new Map<string, SavedProject>();
  let saving: Promise<void> = Promise.resolve();
  const ready = readFile(file, "utf8").then(
    (text) => {
      projects = new Map(Object.entries(JSON.parse(text) as Record<string, SavedProject>));
    },
  ).catch(() => {
    // The first run, or a broken file: folder names stand in for the lost project names.
  });

  const save = () => {
    saving = saving.then(async () => {
      try {
        await writeFile(`${file}.tmp`, JSON.stringify(Object.fromEntries(projects)));
        await rename(`${file}.tmp`, file);
      } catch (error) {
        console.error(`[grid-view] session projects not saved: ${String(error)}`);
      }
    });
    return saving;
  };

  /**
   * The listed sessions, and those of `knownIds` or seen in an earlier list that are missing from it.
   * Deleted sessions are in neither.
   */
  return async (paseo: PaseoApi, knownIds: Iterable<string>): Promise<{ listed: ListedEntry[]; unlisted: FoundSession[] }> => {
    await ready;
    const listed = await listAll(paseo);
    const listedIds = new Set(listed.map(({ agent }) => agent.id));
    /** A folder added again is a new project with the same name; its old sessions belong to it. */
    const keyByName = new Map<string, string>();
    let changed = false;
    for (const { agent, project } of listed) {
      if (!project) continue;
      keyByName.set(project.projectName, project.projectKey);
      const next: SavedProject = { key: project.projectKey, name: project.projectName, workspace: project.workspaceName ?? null };
      const saved = projects.get(agent.id);
      if (saved?.key === next.key && saved.name === next.name && saved.workspace === next.workspace) continue;
      projects.set(agent.id, next);
      changed = true;
    }

    const missing = [...new Set([...knownIds, ...projects.keys()])].filter((id) => !listedIds.has(id));
    const unlisted: FoundSession[] = [];
    const readNext = async () => {
      for (let id = missing.pop(); id !== undefined; id = missing.pop()) {
        let agent: Agent | undefined;
        try {
          agent = (await paseo.agents.ref(id).refresh())?.agent;
        } catch (error) {
          // One session that cannot be read must not hide the others.
          console.error(`[grid-view] session ${id} not read: ${String(error)}`);
          continue;
        }
        if (!agent) {
          // Deleted, not just unlisted.
          if (projects.delete(id)) changed = true;
          continue;
        }
        if (agent.internal) continue;
        const saved = projects.get(id);
        const name = saved?.name ?? folderName(agent.cwd);
        unlisted.push({ agent, project: { key: keyByName.get(name) ?? saved?.key ?? agent.cwd, name, workspace: saved?.workspace ?? null } });
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_READS }, readNext));
    if (changed) await save();
    return { listed, unlisted };
  };
}
