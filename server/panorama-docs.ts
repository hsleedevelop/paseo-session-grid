import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, posix, relative, sep } from "node:path";
import type { Decision, Intent, PanoramaDocs, Plan, Roadmap, Stage } from "../shared/panorama.ts";

/*
 * Reads a project's documents for its Panorama: `docs/intent.md`, `docs/roadmap.md` and the plans it
 * names, `docs/decisions.md` and the ADR folders. Nothing else in the project is read, and only what
 * the screen shows leaves the host.
 */
const MAX_BYTES = 200_000;

interface Section {
  title: string;
  lines: string[];
}

/** Tells, line by line, whether each is in a code block, its fences included. */
function codeFinder(): (line: string) => boolean {
  let open: string | null = null;
  return (line) => {
    const [, fence, rest = ""] = /^\s*(?:(?:[-*+>]|\d+[.)])\s+)*(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (open !== null) {
      // Only as many of the same character or more, alone on the line, end a block.
      if (fence && fence[0] === open[0] && fence.length >= open.length && rest.trim() === "") open = null;
      return true;
    }
    if (!fence || (fence[0] === "`" && rest.includes("`"))) return false;
    open = fence;
    return true;
  };
}

/** The lines before the first `##` heading, and those under each. Code blocks hold no headings. */
function sectionsOf(text: string): { head: string[]; sections: Section[] } {
  const head: string[] = [];
  const sections: Section[] = [];
  const isCode = codeFinder();
  for (const line of text.split(/\r?\n/)) {
    const title = isCode(line) ? undefined : /^##\s+(.+?)\s*#*\s*$/.exec(line)?.[1];
    if (title !== undefined) sections.push({ title, lines: [] });
    else if (sections.length > 0) sections.at(-1)!.lines.push(line);
    // Before the parts, one line can hold several fields, as in `확인: … · 상태: …`.
    else head.push(...line.split(/\s+[·|]\s+/));
  }
  return { head, sections };
}

const textOf = (lines: readonly string[]): string | null => lines.join("\n").trim() || null;

/** What stands after one of the names and a colon, as in `상태: 초안`. */
function fieldOf(lines: readonly string[], names: string): string | null {
  const field = new RegExp(`(?:^|[\\s>*_·|-])(?:${names})\\**\\s*[:：]\\s*(.*)$`, "i");
  for (const line of lines) {
    const value = field.exec(line)?.[1]?.trim();
    if (value) return value;
  }
  return null;
}

/** Whether a document is a draft, and when it was last confirmed. */
function statusOf(head: readonly string[]): { draft: boolean; checkedOn: string | null } {
  return {
    draft: /^\**\s*(초안|draft)/i.test(fieldOf(head, "상태|status") ?? ""),
    checkedOn: /\d{4}-\d{2}-\d{2}/.exec(fieldOf(head, "확인|checked") ?? "")?.[0] ?? null,
  };
}

function parseIntent(text: string): Intent {
  const { head, sections } = sectionsOf(text);
  const part = (title: RegExp) => textOf(sections.find((section) => title.test(section.title))?.lines ?? []);
  return {
    ...statusOf(head),
    line: part(/^(한 줄|one.?line)/i),
    why: part(/^(왜|why)/i),
    goals: part(/^(목표|goals?\b)/i),
    success: part(/^(성공|success)/i),
    nonGoals: part(/하지 않|범위 밖|^(non-goals?|out of scope)/i),
  };
}

/** The state after the last dash of a stage's heading, as in `1. 이름 — 진행 중`. `완료 예정` is not finished. */
const STAGE_STATES: readonly [Stage["state"], RegExp][] = [
  ["now", /^(진행 ?중|지금|in progress|now|current)(?![\w가-힣])/i],
  ["next", /예정|^(다음|대기|시작 전|next|planned|todo|later)(?![\w가-힣])/i],
  ["done", /^(끝남|끝|완료|done|finished)\s*($|[(),.·:\d])/i],
];

function parseHeading(title: string): Pick<Stage, "name" | "state"> {
  const [, name, label] = /^(.*\S)\s+[—–-]\s+(.+)$/.exec(title) ?? [];
  const state = label === undefined ? undefined : STAGE_STATES.find(([, words]) => words.test(label))?.[0];
  return state ? { name: name!, state } : { name: title, state: null };
}

const FIELD = /^(끝나는 조건|until|플랜|plans?|원본|source|확인|checked|상태|status|작성)\s*[:：]/i;

/** A line without its list mark and bold marks. */
const plainLine = (line: string): string => line.trim().replace(/^(?:[-*+>]\s+)+/, "").replace(/\*\*/g, "");

/** The lines of one of the named fields, up to the next field or blank line. Fields can be list items. */
function blockOf(lines: readonly string[], names: string): string[] {
  const name = new RegExp(`^(?:${names})\\s*[:：]\\s*`, "i");
  const plain = lines.map(plainLine);
  const from = plain.findIndex((line) => name.test(line));
  if (from < 0) return [];
  const rest = plain.slice(from + 1);
  const end = rest.findIndex((line) => line === "" || FIELD.test(line));
  return [plain[from]!.replace(name, ""), ...rest.slice(0, end < 0 ? undefined : end)].filter(Boolean);
}

/** Paths as written: plain, in backticks or as a link, several on a line or one per line. Each counts once. */
const pathsOf = (lines: readonly string[]): string[] => [
  ...new Set(
    lines
      .flatMap((line) => line.split(/\s*,\s*/))
      .map((entry) => (/\]\(<?([^)>]+)>?\)/.exec(entry)?.[1] ?? entry).replace(/`/g, "").trim())
      .filter(Boolean)
      .map((path) => posix.normalize(path)),
  ),
];

function parseSources(text: string): Roadmap["sources"] {
  const found = text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s,)>]+)|([^\s,`<>]+\/[^\s,`<>]+|[^\s,`<>]+\.(?:md|html|pdf))/g);
  return [...found].map(([, label, target, url, path]) => {
    const address = target ?? url ?? path!;
    const web = /^https?:\/\//.test(address);
    return { label: label ?? address.replace(/^https?:\/\//, ""), url: web ? address : null };
  });
}

/** Checked and all boxes, without those in code blocks. */
function countBoxes(text: string): Pick<Plan, "done" | "total"> {
  const isCode = codeFinder();
  let done = 0;
  let total = 0;
  for (const line of text.split("\n")) {
    const mark = isCode(line) ? undefined : /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s/.exec(line)?.[1];
    if (mark === undefined) continue;
    total++;
    if (mark !== " ") done++;
  }
  return { done, total };
}

/** A plan's progress. Its path comes from a document, so only Markdown files inside the project are read. */
async function readPlan(root: string, path: string): Promise<Plan> {
  const problem = (reason: Plan["problem"]): Plan => ({ path, done: 0, total: 0, problem: reason });
  const inside = (from: string, to: string) => {
    const way = relative(from, to);
    return way !== "" && way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
  };
  const file = join(root, path);
  if (isAbsolute(path) || !/\.md$/i.test(path) || !inside(root, file)) return problem("refused");
  try {
    const real = await realpath(file);
    if (!inside(await realpath(root), real)) return problem("refused");
    const info = await stat(real);
    if (!info.isFile()) return problem("refused");
    if (info.size > MAX_BYTES) return problem("large");
    return { path, ...countBoxes(await readFile(real, "utf8")), problem: null };
  } catch {
    return problem("missing");
  }
}

async function parseRoadmap(root: string, text: string): Promise<Roadmap> {
  const { head, sections } = sectionsOf(text);
  const stages = await Promise.all(
    sections.map(async ({ title, lines }) => {
      const stage: Stage = {
        ...parseHeading(title),
        until: blockOf(lines, "끝나는 조건|until").join(" ") || null,
        plans: await Promise.all(pathsOf(blockOf(lines, "플랜|plans?")).map((path) => readPlan(root, path))),
      };
      const isNote = stage.state === null && !/^\d/.test(stage.name) && textOf(lines) !== null && !lines.some((line) => FIELD.test(plainLine(line)));
      return { stage, isNote };
    }),
  );
  // Once any heading has a state, text under one without a state, a number or a field is a note.
  const stated = stages.some(({ stage }) => stage.state !== null);
  return {
    ...statusOf(head),
    sources: parseSources(blockOf(head, "원본|source").join(" ")),
    stages: stages.filter(({ isNote }) => !stated || !isNote).map(({ stage }) => stage),
  };
}

const DECISIONS = 5;
const REASON_CHARS = 300;
const DATE = /\d{4}-\d{2}-\d{2}/;

const META = /^\s*(?:[-*+]\s+)?\**(date|status|deciders?|tags|supersedes|superseded by|날짜|작성|상태|결정자)\**\s*[:：]/i;
const MARKED_REASON = /(?:^|[\s*])(?:이유|근거|why|reason)\**\s*[:：]\**\s*(.+)$/i;

/** The paragraphs of the text on one line each, without headings and lines such as `Date: …`. */
const paragraphsOf = (lines: readonly string[]): string[] =>
  lines
    .filter((line) => !META.test(line))
    .map((line) => (/^#{1,6}\s/.test(line) ? "" : line))
    .join("\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);

/** What is marked as the reason, or else the first paragraph. */
function reasonOf(paragraphs: readonly string[]): string | null {
  const reason = paragraphs.map((paragraph) => MARKED_REASON.exec(paragraph)?.[1]).find(Boolean) ?? paragraphs[0];
  if (!reason) return null;
  return reason.length > REASON_CHARS ? `${reason.slice(0, REASON_CHARS - 1).trimEnd()}…` : reason;
}

/** One decision per heading. Once any heading has a date, those without one are notes about the log. */
function parseLog(text: string): Decision[] {
  const all = sectionsOf(text).sections.map(({ title, lines }): Decision => ({
    title: title.replace(/\s*\(?\d{4}-\d{2}-\d{2}\)?\s*/, " ").replace(/^[\s—–:-]+/, "").trim(),
    date: DATE.exec(title)?.[0] ?? null,
    reason: reasonOf(paragraphsOf(lines)),
  }));
  const dated = all.filter(({ date }) => date !== null);
  return dated.length > 0 ? dated : all;
}

function parseAdr(text: string): Decision | null {
  const [, front = "", body = ""] = /^(?:---\r?\n([\s\S]*?)\r?\n---\r?\n)?([\s\S]*)$/.exec(text) ?? [];
  const title = /^#\s+(.+?)\s*$/m.exec(body);
  if (!title) return null;
  const rest = body.slice(title.index + title[0].length);
  const date = fieldOf([...front.split("\n"), ...rest.split("\n")], "date|날짜|작성") ?? "";
  const { head, sections } = sectionsOf(rest);
  const about = (heading: RegExp) => sections.filter((section) => heading.test(section.title)).flatMap(({ lines }) => paragraphsOf(lines));
  const reason = reasonOf([...paragraphsOf(head), ...about(/이유|근거|배경|맥락|context|why|rationale/i), ...about(/결정|decision/i)]);
  return { title: title[1]!, date: DATE.exec(date)?.[0] ?? null, reason };
}

/** Newest first. Those without a date follow, in the reverse of the order they are written in. */
const newestFirst = (decisions: readonly Decision[]): Decision[] =>
  [...decisions].reverse().sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

export async function readPanorama(root: string): Promise<PanoramaDocs> {
  const large: string[] = [];
  const read = async (path: string): Promise<string | null> => {
    const file = join(root, path);
    const size = await stat(file).then((info) => (info.isFile() ? info.size : null), () => null);
    if (size === null) return null;
    if (size > MAX_BYTES) return large.push(path), null;
    return readFile(file, "utf8").catch(() => null);
  };
  const readAdrs = async (path: string) => {
    const names = await readdir(join(root, path)).catch(() => []);
    const texts = await Promise.all(names.filter((name) => /^\d.*\.md$/i.test(name)).sort().map((name) => read(`${path}/${name}`)));
    return texts.flatMap((text) => (text === null ? [] : (parseAdr(text) ?? [])));
  };
  const [intent, roadmap, log, ...adrs] = await Promise.all([read("docs/intent.md"), read("docs/roadmap.md"), read("docs/decisions.md"), readAdrs("docs/adr"), readAdrs("adr")]);
  return {
    intent: intent === null ? null : parseIntent(intent),
    roadmap: roadmap === null ? null : await parseRoadmap(root, roadmap),
    decisions: newestFirst([...adrs.flat(), ...(log === null ? [] : parseLog(log))]).slice(0, DECISIONS),
    large: large.sort(),
  };
}
