import assert from "node:assert/strict";
import { test } from "node:test";
import { answeredApprovals, commandRules, matchCommands, suggestRules, type ApprovalRecord } from "../server/allow-rules.ts";

const time = (seconds: number) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString();

/** One request and its answer. */
function approval(id: string, at: number, wait: number, extra: { name?: string; kind?: string; behavior?: "allow" | "deny"; toolUseId?: string } = {}): ApprovalRecord[] {
  const { behavior = "allow", ...request } = extra;
  return [
    { t: "req", agentId: "agent", id, at: time(at), name: "Bash", kind: "tool", ...request },
    { t: "res", id, at: time(at + wait), behavior },
  ];
}

function suggest(rows: { command: string; behavior?: "allow" | "deny"; wait?: number }[]) {
  const records = rows.flatMap((row, i) => approval(String(i), i * 100, row.wait ?? 10, { behavior: row.behavior }));
  return suggestRules(answeredApprovals(records), new Map(rows.map((row, i) => [String(i), row.command])));
}

test("commands become prefix rules", () => {
  const cases: [string, string[]][] = [
    ["prettier --check .", ["Bash(prettier *)"]],
    ["npm run build -- --watch", ["Bash(npm run *)"]],
    ["cd app && NODE_ENV=test CI=1 npm test 2>&1 | tail -5", ["Bash(npm test *)"]],
    ["git add a.txt; git commit -m 'one && two; three'\ngit add b.txt", ["Bash(git add *)", "Bash(git commit *)"]],
    ['jq ".a | .b" x.json || eslint "$DIR" >/dev/null 2>&1 & vitest', ["Bash(jq *)", "Bash(eslint *)", "Bash(vitest *)"]],
    ["# build\nnpm run \\\n  build &&\n  tsc", ["Bash(npm run *)", "Bash(tsc *)"]],
  ];
  for (const [command, rules] of cases) assert.deepEqual(commandRules(command), rules, command);
});

test("commands that cannot be parsed confidently give nothing", () => {
  for (const command of [
    "eslint $(git ls-files)", "eslint `cat list`", 'eslint "$(cat list)"', "git commit -F - <<'EOF'\nmessage\nEOF",
    "for f in *.ts; do eslint $f; done", "if true; then tsc; fi", "(tsc)", "{ tsc; }", "tsc > out.txt", "tsc 2>>log", "tsc &> log", "jq . < in.json",
    "npm test &&", "&& npm test", "eslint 'open", "$TOOL run", "./script.sh", "/usr/bin/eslint .", '"eslint" .', "git", "git -C dir status", "pnpm --filter app test",
  ]) assert.deepEqual(commandRules(command), [], command);
});

test("dangerous commands give nothing, even beside safe ones", () => {
  for (const command of [
    "rm -rf dist", "sudo tsc", "curl example.com", "bash -c tsc", "python3.12 x.py", "node x.js", "npx tsc", "pnpm dlx tsc", "npm exec tsc", "xargs tsc",
    "find . -delete", "sed -i s/a/b/ x", "env tsc", "timeout 5 tsc", "git push origin main", "git reset --hard", "git clean -f", "git checkout .",
    "git config a b", "docker run x", "docker exec x y", "gh api user", "glab api user", "adb shell ls", "nx exec tsc", "tsc && git push", "tsc | tee log",
  ]) assert.deepEqual(commandRules(command), [], command);
});

test("a rule needs three allowed requests, and counts one request once", () => {
  assert.deepEqual(suggest([{ command: "tsc" }, { command: "tsc -p a" }]), []);
  assert.deepEqual(suggest([{ command: "tsc; tsc" }, { command: "tsc", wait: 20 }, { command: "tsc" }]), [{ rule: "Bash(tsc *)", allowed: 3, waitMs: 40_000 }]);
});

test("a person's denial blocks a rule, an automatic answer counts for nothing", () => {
  const allowed = [{ command: "git add a" }, { command: "git add b" }, { command: "git add c" }];
  assert.deepEqual(suggest([...allowed, { command: "git add d > log", behavior: "deny" }]), []);
  assert.equal(suggest([...allowed, { command: "git add d", behavior: "deny", wait: 0 }]).length, 1);
  assert.equal(suggest([...allowed, { command: "git commit", behavior: "deny" }]).length, 1);
  assert.deepEqual(suggest(allowed.map((item) => ({ ...item, wait: 0 }))), []);
});

test("other tools: only named MCP tools, and only requests of kind tool", () => {
  const rulesFor = (name: string, kind = "tool") =>
    suggestRules(answeredApprovals([0, 1, 2].flatMap((i) => approval(String(i), i * 100, 5, { name, kind }))), new Map()).map((r) => r.rule);
  assert.deepEqual(rulesFor("mcp__docs__search_pages"), ["mcp__docs__search_pages"]);
  for (const name of ["Write", "Edit", "docs.search", "mcp__docs", "mcp__a__b__c", "mcp__box__run_code"]) assert.deepEqual(rulesFor(name), [], name);
  assert.deepEqual(rulesFor("mcp__docs__search_pages", "question"), []);
});

test("commands are matched by ID, or for older records by the first call to change after the answer", () => {
  const calls = [
    { callId: "before", at: time(98), command: "before" },
    { callId: "approved", at: time(705), command: "approved" },
    { callId: "later", at: time(710), command: "later" },
  ];
  const match = (records: ApprovalRecord[]) => [...matchCommands(answeredApprovals(records), calls).values()];
  assert.deepEqual(match(approval("1", 100, 600)), ["approved"]);
  assert.deepEqual(match(approval("1", 100, 600, { toolUseId: "later" })), ["later"]);
  assert.deepEqual(match(approval("1", 100, 600, { toolUseId: "missing" })), []);
  assert.deepEqual(match(approval("1", 100, 500)), []);
  assert.deepEqual(match([...approval("1", 100, 600), ...approval("2", 100, 601)]), ["approved", "later"]);
});
