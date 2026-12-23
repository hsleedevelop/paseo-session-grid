/**
 * Works out which Claude Code permission rules would have saved approvals that were always allowed.
 * Pure: the caller supplies the records and the commands, and nothing here is stored.
 * Rule syntax: https://code.claude.com/docs/en/permissions
 */

/**
 * `name`, `kind` and `behavior` were added in 1.3; older records lack them and count as unclassified.
 * `toolUseId` names the tool call the request was for, so its command can be looked up without being kept.
 */
export type ApprovalRecord =
  | { t: "req"; agentId: string; id: string; at: string; name?: string; kind?: string; toolUseId?: string }
  | { t: "res"; id: string; at: string; behavior?: "allow" | "deny" };
export type AnsweredApproval = Extract<ApprovalRecord, { t: "req" }> & { answeredAt: string; behavior?: "allow" | "deny"; waitMs: number };
export type BashCall = { callId: string; at: string; command: string };
export type AllowRule = { rule: string; allowed: number; waitMs: number };

const MIN_ALLOWED = 3;
/** A denial this soon after the request is an automatic cancel, not a person's answer. */
const AUTO_DENY_MS = 1000;
/** How long after the answer a call without a recorded ID may finish and still be taken as the one approved. */
const MATCH_WINDOW_MS = 30_000;

const words = (text: string) => text.trim().split(/\s+/);

/** Never suggested: these can run arbitrary code, reach other machines, or destroy data. */
const NEVER = new Set(
  words(`
    sh bash zsh fish dash ksh csh tcsh eval exec source builtin command set export alias trap
    python node ruby perl php lua osascript tsx ts-node deno bun java swift irb expect awk gawk mawk sed gsed
    ed ex vi vim nvim nano emacs less more man
    npx pnpx bunx uv uvx pip pipx poetry gem bundle corepack direnv devbox mise asdf nix nix-shell
    xargs parallel find fd entr env make gmake just xcrun open script tmux screen
    watch timeout gtimeout time nice ionice nohup stdbuf setsid flock noglob nocorrect caffeinate chroot
    curl wget ssh scp sftp rsync nc ncat socat telnet ftp
    sudo doas su security crontab at launchctl systemctl defaults
    rm rmdir unlink mv cp ln dd tee truncate shred install tar patch chmod chown chgrp chflags kill pkill killall diskutil
    sqlite sqlite3 psql mysql mongosh redis-cli
    adb fastlane
    aws gcloud az terraform tofu pulumi helm ansible ansible-playbook heroku fly vercel netlify wrangler supabase firebase
    claude codex gemini opencode
  `),
);

/** Commands whose second word decides what they do, so rules name both, with the second words never suggested. */
const SUBCOMMANDS = new Map(
  Object.entries({
    git: `push reset clean checkout config restore rm switch rebase stash branch tag worktree submodule bisect filter-branch
      update-ref reflog gc prune difftool mergetool`,
    gh: "api alias auth codespace cs extension ext gpg-key release repo secret ssh-key variable workflow",
    glab: "api alias auth config release repo securefile ssh-key token variable",
    npm: "exec x install i ci add uninstall remove rm create init publish unpublish config token",
    pnpm: "exec dlx install i add remove rm create publish config store",
    yarn: "exec dlx install add remove create init publish config node",
    cargo: "run install uninstall publish yank clean",
    go: "run install get generate clean env tool",
    docker: "run exec rm rmi kill cp create system volume container image compose builder context",
    podman: "run exec rm rmi kill cp create system volume container image compose machine",
    kubectl: "exec run delete apply create replace patch edit drain cp debug attach config",
    nx: "exec reset release",
    expo: "publish install",
    eas: "submit update deploy env secret credentials channel branch",
    pod: "install update trunk repo cache deintegrate",
    brew: "install reinstall uninstall remove rm upgrade tap cleanup autoremove services bundle sh ruby irb exec edit",
    paseo: "run send import delete archive stop mode permit terminal schedule heartbeat script plugin daemon worktree workspace agent",
  }).map(([cli, never]) => [cli, new Set(words(never))] as const),
);

/** MCP tools whose name says they run code or destroy data. */
const NEVER_MCP_TOOL = /(^|[_-])(bash|shell|terminal|exec|execute|eval|evaluate|code|kill|delete|remove|destroy)([_-]|$)/i;

/** Claude Code already runs these without asking, so a rule for them would change nothing. */
const NO_RULE_NEEDED = new Set(words("cd ls cat echo pwd head tail grep wc which diff stat du"));

const RESERVED = new Set(words("if then else elif fi for while until do done case esac select function coproc in"));

/**
 * Splits a shell command into simple commands of raw words (quotes kept). Null when it holds anything
 * beyond plain commands: substitutions, heredocs, subshells, or redirections other than to /dev/null.
 */
function splitCommand(command: string): string[][] | null {
  const segments: string[][] = [];
  let segment: string[] = [];
  let word = "";
  /** After `&&`, `||` or `|`, which need a command to follow. */
  let dangling = false;
  const endWord = () => {
    if (word) segment.push(word);
    word = "";
  };
  const endSegment = () => {
    endWord();
    if (!segment.length) return false;
    segments.push(segment);
    segment = [];
    dangling = false;
    return true;
  };
  for (let i = 0; i < command.length; i++) {
    const rest = command.slice(i, i + 2);
    const char = command[i]!;
    if (rest === "\\\n") i++;
    else if (char === "\\") {
      if (rest.length < 2) return null;
      word += rest;
      i++;
    } else if (char === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) return null;
      word += command.slice(i, end + 1);
      i = end;
    } else if (char === '"') {
      const quoted = /^"(?:[^"\\`$]|\\[\s\S]|\$(?!\())*"/.exec(command.slice(i))?.[0];
      if (!quoted) return null;
      word += quoted;
      i += quoted.length - 1;
    } else if (/[`()<]/.test(char) || rest === "$'") return null;
    else if (char === "#" && !word) {
      const end = command.indexOf("\n", i);
      i = (end < 0 ? command.length : end) - 1;
    } else if (char === ">" || rest === "&>") {
      const target = /^(?:&?>>?[ \t]*\/dev\/null|>&(?:\d|-))(?=[\s;&|]|$)/.exec(command.slice(i))?.[0];
      if (!target) return null;
      if (/^\d+$/.test(word)) word = "";
      endWord();
      i += target.length - 1;
    } else if (rest === "&&" || char === "|") {
      if (!endSegment()) return null;
      dangling = true;
      if (rest === "&&" || rest === "||" || rest === "|&") i++;
    } else if (char === "\n") endSegment();
    else if (char === ";" || char === "&") {
      if (!endSegment()) return null;
    } else if (/\s/.test(char)) endWord();
    else word += char;
  }
  endSegment();
  return dangling ? null : segments;
}

/**
 * The rules that together would let `command` run without asking. Claude Code checks each part of a
 * compound command on its own, so one part that gets no rule leaves the whole command without any.
 */
export function commandRules(command: string): string[] {
  const rules = new Set<string>();
  for (const segment of splitCommand(command) ?? []) {
    const start = segment.findIndex((word) => !/^[A-Za-z_]\w*\+?=/.test(word));
    if (start < 0) continue;
    const [name, sub] = segment.slice(start) as [string, string?];
    if (NO_RULE_NEEDED.has(name)) continue;
    // A path, variable or quoted name is not matched, or not safely, by a rule on the plain name.
    if (!/^[A-Za-z0-9_][\w.+-]*$/.test(name) || RESERVED.has(name)) return [];
    if (NEVER.has(name) || NEVER.has(name.replace(/[\d.]+$/, ""))) return [];
    const neverSub = SUBCOMMANDS.get(name);
    if (!neverSub) {
      rules.add(`Bash(${name} *)`);
      continue;
    }
    if (!sub || !/^[a-z][\w:-]*$/i.test(sub) || neverSub.has(sub)) return [];
    rules.add(`Bash(${name} ${sub} *)`);
  }
  return [...rules];
}

/** Only `mcp__server__tool`: with a further `__` the server's name is unclear, and the rule may not match. */
function mcpRules(name: string): string[] {
  const tool = /^mcp__(?:(?!__)[\w-])+(?<!_)__((?:(?!__)[\w-])+)$/.exec(name)?.[1];
  return tool && !NEVER_MCP_TOOL.test(tool) ? [name] : [];
}

/** Tool approvals paired with their answers; open requests, questions, plans and automatic cancels are left out. */
export function answeredApprovals(records: ApprovalRecord[]): AnsweredApproval[] {
  const requested = new Map<string, Extract<ApprovalRecord, { t: "req" }>>();
  const answered: AnsweredApproval[] = [];
  for (const row of records) {
    if (row.t === "req") {
      requested.set(row.id, row);
      continue;
    }
    const req = requested.get(row.id);
    requested.delete(row.id);
    if (req?.kind !== "tool") continue;
    const waitMs = Math.max(0, Date.parse(row.at) - Date.parse(req.at));
    if (row.behavior === "deny" && waitMs <= AUTO_DENY_MS) continue;
    answered.push({ ...req, answeredAt: row.at, behavior: row.behavior, waitMs });
  }
  return answered;
}

/**
 * Finds each approval's command among its agent's Bash calls. A stored call
 * carries the time it last changed, which is after the answer however long the request waited, so
 * records without an ID take the first call to change after their answer.
 */
export function matchCommands(approvals: AnsweredApproval[], calls: BashCall[]): Map<string, string> {
  const byId = new Map(calls.map((call) => [call.callId, call]));
  const claimed = new Set(approvals.map((a) => a.toolUseId));
  const inOrder = [...calls].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const found = new Map<string, string>();
  for (const approval of [...approvals].sort((a, b) => Date.parse(a.answeredAt) - Date.parse(b.answeredAt))) {
    const answeredAt = Date.parse(approval.answeredAt);
    const call = approval.toolUseId
      ? byId.get(approval.toolUseId)
      : inOrder.find(({ callId, at }) => {
          const after = Date.parse(at) - answeredAt;
          return after >= 0 && after <= MATCH_WINDOW_MS && !claimed.has(callId);
        });
    if (!call) continue;
    claimed.add(call.callId);
    found.set(approval.id, call.command);
  }
  return found;
}

/** Rules for what was allowed at least three times and never denied, longest total wait first. */
export function suggestRules(approvals: AnsweredApproval[], commands: ReadonlyMap<string, string>): AllowRule[] {
  const rules = new Map<string, AllowRule>();
  const denied = new Set<string>();
  /** Denied commands as space-separated words, so any rule naming a part of one is found even if it cannot be parsed. */
  const deniedCommands: string[] = [];
  for (const approval of approvals) {
    const command = commands.get(approval.id) ?? "";
    if (approval.behavior === "deny") {
      denied.add(approval.name ?? "");
      deniedCommands.push(` ${command.replace(/[\s;&|()`]+/g, " ")} `);
    }
    if (approval.behavior !== "allow") continue;
    for (const rule of approval.name === "Bash" ? commandRules(command) : mcpRules(approval.name ?? "")) {
      const row = rules.get(rule) ?? { rule, allowed: 0, waitMs: 0 };
      row.allowed++;
      row.waitMs += approval.waitMs;
      rules.set(rule, row);
    }
  }
  return [...rules.values()]
    .filter(({ rule, allowed }) => {
      const prefix = /^Bash\((.+) \*\)$/.exec(rule)?.[1];
      return allowed >= MIN_ALLOWED && !(prefix ? deniedCommands.some((command) => command.includes(` ${prefix} `)) : denied.has(rule));
    })
    .sort((a, b) => b.waitMs - a.waitMs || b.allowed - a.allowed);
}
