import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionFinder } from "../server/unlisted-sessions.ts";

type Finder = ReturnType<typeof createSessionFinder>;
type Paseo = Parameters<Finder>[0];

/** A daemon with sessions by ID, each in a project (listed) or in none that still exists (not listed). */
function daemon(sessions: Record<string, { cwd: string; project?: [key: string, name: string]; internal?: boolean; broken?: boolean }>, pageSize = 200) {
  const reads: string[] = [];
  const agent = (id: string) => ({ id, cwd: sessions[id]!.cwd, internal: sessions[id]!.internal });
  const paseo = {
    agents: {
      list: async ({ page }: { page: { cursor?: string } }) => {
        const all = Object.keys(sessions).filter((id) => sessions[id]!.project);
        const start = Number(page.cursor ?? 0);
        const end = start + pageSize;
        return {
          entries: all.slice(start, end).map((id) => {
            const [projectKey, projectName] = sessions[id]!.project!;
            return { agent: agent(id), project: { projectKey, projectName, workspaceName: "main" } };
          }),
          pageInfo: { hasMore: end < all.length, nextCursor: end < all.length ? String(end) : null },
        };
      },
      ref: (id: string) => ({
        refresh: async () => {
          reads.push(id);
          if (sessions[id]?.broken) throw new Error("unreadable");
          return sessions[id] ? { agent: agent(id), project: null } : null;
        },
      }),
    },
  };
  return { paseo: paseo as unknown as Paseo, reads };
}

async function withFile(run: (file: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "grid-unlisted-"));
  try {
    await run(join(dir, "session-projects.json"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const found = async (finder: Finder, paseo: Paseo, known: string[] = []) =>
  (await finder(paseo, known)).unlisted.map(({ agent, project }) => [agent.id, project.name, project.key]).sort();

test("a known session missing from the list is found and named after its folder", async () => {
  await withFile(async (file) => {
    const { paseo, reads } = daemon({ a: { cwd: "/p/one", project: ["k1", "one"] }, b: { cwd: "/p/gone" } });
    assert.deepEqual(await found(createSessionFinder(file), paseo, ["a", "b"]), [["b", "gone", "/p/gone"]]);
    assert.deepEqual(reads, ["b"]);
  });
});

test("a session keeps its project's name after the project is removed, also after a restart", async () => {
  await withFile(async (file) => {
    await createSessionFinder(file)(daemon({ a: { cwd: "/worktrees/x/fix", project: ["k1", "My app"] } }).paseo, []);
    const { paseo } = daemon({ a: { cwd: "/worktrees/x/fix" } });
    assert.deepEqual(await found(createSessionFinder(file), paseo), [["a", "My app", "k1"]]);
  });
});

test("a folder added again takes its old sessions", async () => {
  await withFile(async (file) => {
    const { paseo } = daemon({ old: { cwd: "/p/app" }, now: { cwd: "/p/app", project: ["k2", "app"] } });
    assert.deepEqual(await found(createSessionFinder(file), paseo, ["old"]), [["old", "app", "k2"]]);
  });
});

test("deleted, internal and unreadable sessions are left out, and a deleted one is forgotten", async () => {
  await withFile(async (file) => {
    const finder = createSessionFinder(file);
    await finder(daemon({ a: { cwd: "/p/app", project: ["k1", "app"] } }).paseo, []);
    const { paseo } = daemon({ hidden: { cwd: "/p/app", internal: true }, bad: { cwd: "/p/app", broken: true }, ok: { cwd: "/p/app" } });
    assert.deepEqual(await found(finder, paseo, ["a", "hidden", "bad", "ok"]), [["ok", "app", "/p/app"]]);
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {});
  });
});

test("sessions on later pages of the list are not taken for missing", async () => {
  await withFile(async (file) => {
    const { paseo, reads } = daemon(Object.fromEntries(["a", "b", "c"].map((id) => [id, { cwd: "/p", project: ["k", "p"] as [string, string] }])), 1);
    assert.deepEqual(await found(createSessionFinder(file), paseo, ["a", "b", "c"]), []);
    assert.deepEqual(reads, []);
  });
});
