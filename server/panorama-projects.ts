import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";
import type { PanoramaProject } from "../shared/panorama.ts";
import { readPanorama } from "./panorama-docs.ts";

const run = promisify(execFile);
/** A new commit matters only for which Mac's copy is newer, so Git is not asked on every read. */
const GIT_FRESH_MS = 5 * 60_000;

interface ListedProject {
  projectId: string;
  projectDisplayName: string;
  projectCustomName?: string | null;
  projectRootPath: string;
}

type Repository = Pick<PanoramaProject, "remote" | "committedAt">;

async function readRepository(root: string): Promise<Repository> {
  // Answers null for a folder without Git, without a remote or without a commit.
  const git = (...args: string[]) =>
    run("git", ["-C", root, ...args], { timeout: 5_000, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }).then(({ stdout }) => stdout.trim(), () => null);
  const [prefix, remote, committedAt] = await Promise.all([git("rev-parse", "--show-prefix"), git("config", "--get", "remote.origin.url"), git("log", "-1", "--format=%cI")]);
  return {
    // The address can hold a password.
    remote: prefix === "" && remote ? remote.replace(/^(\w+:\/\/)[^@/]+@/, "$1") : null,
    committedAt: committedAt || null,
  };
}

/** Reads the host's projects. Gives null for them when they are still as in the caller's version. */
export function createProjectReader() {
  const repositories = new Map<string, { at: number; value: Promise<Repository> }>();
  const repositoryOf = (root: string) => {
    const known = repositories.get(root);
    if (known && Date.now() - known.at < GIT_FRESH_MS) return known.value;
    const value = readRepository(root);
    repositories.set(root, { at: Date.now(), value });
    return value;
  };
  return async (listed: readonly ListedProject[], version: string | null): Promise<{ version: string; projects: PanoramaProject[] | null }> => {
    const found = await Promise.all(
      listed.map(async ({ projectId, projectDisplayName, projectCustomName, projectRootPath: root }): Promise<PanoramaProject | null> => {
        if (!(await stat(root).then((info) => info.isDirectory(), () => false))) return null;
        const [repository, docs] = await Promise.all([repositoryOf(root), readPanorama(root)]);
        return { projectId, name: projectCustomName || projectDisplayName, root, ...repository, docs };
      }),
    );
    const projects = found.filter((project) => project !== null);
    const next = createHash("sha1").update(JSON.stringify(projects)).digest("hex");
    return { version: next, projects: next === version ? null : projects };
  };
}
