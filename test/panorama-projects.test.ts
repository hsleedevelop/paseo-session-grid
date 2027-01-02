import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { readPanorama } from "../server/panorama-docs.ts";
import { createDrafter, draftPrompt, INTENT_TEMPLATE, ROADMAP_TEMPLATE } from "../server/panorama-draft.ts";
import { createProjectReader } from "../server/panorama-projects.ts";

async function folder(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "panorama-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("the projects come with their repository, and only once while nothing changes", async (t) => {
  const dir = await folder(t);
  const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { env: { ...process.env, GIT_COMMITTER_DATE: "2027-01-02T03:00:00Z" } });
  git("init", "-q");
  git("remote", "add", "origin", "https://me:token@git.x/team/app.git");
  await mkdir(join(dir, "packages/one/docs"), { recursive: true });
  await writeFile(join(dir, "packages/one/docs/intent.md"), "## 목표\n\n하나");
  git("add", ".");
  git("commit", "-qm", "one");
  const plain = await folder(t);
  const projects = [
    { projectId: "a", projectDisplayName: "app", projectRootPath: dir },
    { projectId: "b", projectDisplayName: "one", projectCustomName: "First", projectRootPath: join(dir, "packages/one") },
    { projectId: "c", projectDisplayName: "plain", projectRootPath: plain },
    { projectId: "d", projectDisplayName: "gone", projectRootPath: join(plain, "gone") },
  ];
  const read = createProjectReader();
  const first = await read(projects, null);
  assert.deepEqual(first.projects?.map(({ name, remote, committedAt, docs }) => [name, remote, committedAt && Date.parse(committedAt), docs.intent?.goals]), [
    ["app", "https://git.x/team/app.git", Date.parse("2027-01-02T03:00:00Z"), undefined],
    // A part of a repository is not the repository, so it goes by its name.
    ["First", null, Date.parse("2027-01-02T03:00:00Z"), "하나"],
    ["plain", null, null, undefined],
  ]);
  assert.deepEqual(await read(projects, first.version), { version: first.version, projects: null });
  await writeFile(join(dir, "packages/one/docs/intent.md"), "## 목표\n\n둘");
  const changed = await read(projects, first.version);
  assert.equal(changed.projects?.[1]?.docs.intent?.goals, "둘");
});

test("documents written from the templates show as an empty draft", async (t) => {
  const dir = await folder(t);
  await mkdir(join(dir, "docs"));
  await writeFile(join(dir, "docs/intent.md"), INTENT_TEMPLATE);
  await writeFile(join(dir, "docs/roadmap.md"), ROADMAP_TEMPLATE);
  const { intent, roadmap } = await readPanorama(dir);
  assert.deepEqual(intent, { draft: true, checkedOn: null, line: null, why: null, goals: null, success: null, nonGoals: null });
  assert.equal(roadmap?.draft, true);
  assert.deepEqual(roadmap?.stages.map(({ state }) => state), ["done", "now", "next"]);
  assert.ok(draftPrompt("/w/app").includes(INTENT_TEMPLATE) && draftPrompt("/w/app").includes(ROADMAP_TEMPLATE));
});

interface FakeAgent { id: string; provider: string; model: string | null; currentModeId: string | null; thinkingOptionId: string | null; labels: Record<string, string> }

/** The daemon's list and create, as far as the drafter uses them. Its `projectKeys` are project ids (seen on 0.23.3). */
function fakePaseo(byProject: Record<string, FakeAgent[]>) {
  const created: { config: unknown; cwd: string; labels?: Record<string, string> }[] = [];
  return {
    created,
    agents: {
      async list({ filter }: { filter?: { projectKeys?: string[]; labels?: Record<string, string> } } = {}) {
        const from = filter?.projectKeys ? filter.projectKeys.flatMap((key) => byProject[key] ?? []) : Object.values(byProject).flat();
        const labels = Object.entries(filter?.labels ?? {});
        return { entries: from.filter((agent) => labels.every(([name, value]) => agent.labels[name] === value)).map((agent) => ({ agent })) };
      },
      async create(options: { config: unknown; cwd: string; labels?: Record<string, string> }) {
        created.push(options);
        const id = `new${created.length}`;
        (byProject.p1 ??= []).push({ id, provider: "claude", model: null, currentModeId: null, thinkingOptionId: null, labels: options.labels ?? {} });
        return { id };
      },
    },
  };
}
const agent = (id: string, change: Partial<FakeAgent> = {}): FakeAgent => ({ id, provider: "claude", model: "opus", currentModeId: "auto", thinkingOptionId: "high", labels: {}, ...change });
const APP = { projectId: "p1", projectKey: "remote:git.x/team/app", projectRootPath: "/w/app" };

test("a draft session starts in the project's folder with the model of its latest session", async () => {
  const paseo = fakePaseo({ other: [agent("x", { model: "haiku" })], p1: [agent("a")] });
  assert.deepEqual(await createDrafter()(paseo, APP), { agentId: "new1" });
  assert.deepEqual([paseo.created[0]?.cwd, paseo.created[0]?.config], ["/w/app", { provider: "claude/opus", thinkingOptionId: "high" }]);
});

test("the permission mode is the provider's own, not that of another session", async () => {
  const paseo = fakePaseo({ p1: [agent("a", { currentModeId: "bypassPermissions" })] });
  await createDrafter()(paseo, APP);
  assert.equal("modeId" in (paseo.created[0]?.config as object), false);
});

test("a project without sessions takes the model of the host's latest one", async () => {
  const paseo = fakePaseo({ other: [agent("x", { model: null, currentModeId: null, thinkingOptionId: null })] });
  await createDrafter()(paseo, APP);
  assert.deepEqual(paseo.created[0]?.config, { provider: "claude" });
});

test("a second press opens the session that is already drafting", async () => {
  const paseo = fakePaseo({ p1: [agent("a")] });
  const create = createDrafter();
  assert.deepEqual(await Promise.all([create(paseo, APP), create(paseo, APP)]), [{ agentId: "new1" }, { agentId: "new1" }]);
  assert.deepEqual(await create(paseo, APP), { agentId: "new1" });
  assert.equal(paseo.created.length, 1);
});
