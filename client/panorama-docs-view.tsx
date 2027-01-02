import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { Plan, Stage } from "../shared/panorama";
import { Chip } from "./chip";
import { NoteText } from "./dashboard-view";
import { withAlpha } from "./palette";
import { progressOf } from "./panorama-model";
import { createPanorama, type ProjectCopy } from "./panorama-source";
import type { SessionRow } from "./timeline-model";
import type { LiveSessions } from "./use-live-sessions";

const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 } as const;
const GAP = 12;
/** The narrowest column that still reads well. */
const BOX_MIN = 320;
const STAGE_MIN = 190;
const DOT = 19;

const UNWRITTEN = "작성 필요";
const PROBLEM: Record<NonNullable<Plan["problem"]>, string> = { missing: "파일 없음", large: "200KB가 넘어 세지 않음", refused: "저장소의 .md 파일이 아님" };

export function Part({ theme, title, children }: { theme: PluginTheme; title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "600" }}>{title}</Text>
      {children}
    </View>
  );
}

/** A short word about a state, in its color. */
export function Mark({ text, tone }: { text: string; tone: string }) {
  return (
    <Text style={{ color: tone, fontSize: 12, fontWeight: "600", paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, overflow: "hidden", backgroundColor: withAlpha(tone, 0.14) }}>{text}</Text>
  );
}

interface CreateChipProps extends Pick<PluginScreenProps, "theme" | "navigation"> {
  copy: ProjectCopy;
  /** The open session that is already drafting. */
  drafting: SessionRow | null;
  hosts: LiveSessions["hosts"];
  /** The hosts whose documents have been read. */
  readHostIds: ReadonlySet<string>;
}

/**
 * Starts the session that drafts the missing documents, or goes to the one already open. Documents kept
 * out of Git can be on a Mac that has not answered, so then it takes a second press.
 */
export function CreatePanoramaChip({ theme, navigation, copy, drafting, hosts, readHostIds }: CreateChipProps) {
  const { colors } = theme;
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [warned, setWarned] = useState(false);
  if (!navigation) return null;
  const online = hosts.some(({ serverId, status }) => serverId === copy.hostId && status === "online");
  const unread = hosts.filter(({ serverId }) => !readHostIds.has(serverId)).map(({ label }) => label).join(", ");
  const warning = warned && unread !== "" && !drafting && !state.busy;
  const open = (agentId: string) => navigation.openAgent({ agentId, serverId: copy.hostId });
  const create = async () => {
    setState({ busy: true, error: null });
    try {
      open(await createPanorama(copy));
      setState({ busy: false, error: null });
    } catch (error) {
      setState({ busy: false, error: error instanceof Error ? error.message : String(error) });
    }
  };
  return (
    <View style={[row, { flexShrink: 1 }]}>
      <Chip
        theme={theme}
        label={drafting ? "Open Draft Session" : state.busy ? "Creating…" : warning ? "Create Anyway" : "Create Panorama"}
        leading={<Icon name={drafting ? "ArrowRight" : "Plus"} size={13} color={colors.accent} />}
        selected={false}
        disabled={state.busy || (!drafting && !online)}
        onPress={() => {
          if (drafting) open(drafting.agentId);
          else if (unread !== "" && !warned) setWarned(true);
          else void create();
        }}
      />
      {warning ? <Text style={{ flexShrink: 1, color: colors.statusWarning, fontSize: 12 }}>{`${unread}의 문서를 읽지 못했습니다. 그쪽에 이미 있을 수 있습니다.`}</Text> : null}
      {state.error ? <Text style={{ flexShrink: 1, color: colors.statusDanger, fontSize: 12 }}>{`세션을 열지 못했습니다: ${state.error}`}</Text> : null}
    </View>
  );
}

interface TabProps {
  theme: PluginTheme;
  copy: ProjectCopy | null;
  width: number;
  /** Shown where a document is missing. */
  create: ReactNode;
  /** Opens a file of the project, when a workspace of it is open. */
  openFile?: (path: string) => void;
}

/** Why a tab is empty, with the way to fill it. */
function Missing({ theme, copy, path, create }: Pick<TabProps, "theme" | "copy" | "create"> & { path: string }) {
  const text = !copy
    ? "이 프로젝트의 문서를 읽은 Mac이 없습니다. Mac이 꺼져 있거나 플러그인이 이전 버전일 수 있습니다."
    : copy.docs.large.includes(path)
      ? `${path}가 200KB를 넘어 읽지 않았습니다.`
      : `${path}가 아직 없습니다.`;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 20 }}>{text}</Text>
      {copy && !copy.docs.large.includes(path) ? create : null}
    </View>
  );
}

function Source({ theme, label, onOpen }: { theme: PluginTheme; label: string; onOpen?: () => void }) {
  const { colors } = theme;
  return onOpen ? (
    <Chip theme={theme} label={label} leading={<Icon name="ExternalLink" size={13} color={colors.accent} />} selected={false} onPress={onOpen} />
  ) : (
    <Text selectable style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 12 }}>{label}</Text>
  );
}

function Box({ theme, title, text }: { theme: PluginTheme; title: string; text: string | null }) {
  const { colors } = theme;
  return (
    <View style={{ flex: 1, gap: 6, padding: 14, borderRadius: 12, borderWidth: 1, borderStyle: text ? "solid" : "dashed", borderColor: text ? colors.border : withAlpha(colors.foregroundMuted, 0.5), backgroundColor: text ? colors.surface1 : undefined }}>
      <Text accessibilityRole="header" style={{ color: text ? colors.foreground : colors.foregroundMuted, fontSize: 14, fontWeight: "600" }}>{title}</Text>
      {text ? <Markdown>{text}</Markdown> : <Text style={{ color: colors.foregroundMuted, fontSize: 13 }}>{UNWRITTEN}</Text>}
    </View>
  );
}

/** Why the project exists, and what was decided last. */
export function BlueprintTab({ theme, copy, width, create, openFile }: TabProps) {
  const { colors } = theme;
  const { intent = null, decisions = [], large = [] } = copy?.docs ?? {};
  const columns = width >= 2 * BOX_MIN + GAP ? 2 : 1;
  const boxes = intent
    ? [
        ["왜 만드나", intent.why],
        ["목표", intent.goals],
        ["성공의 모습", intent.success],
        ["하지 않을 것", intent.nonGoals],
      ] as const
    : [];
  const files = [intent || large.includes("docs/intent.md") ? "docs/intent.md" : null, ...large.filter((path) => path !== "docs/intent.md" && path !== "docs/roadmap.md")].filter((path) => path !== null);
  return (
    <>
      {intent ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", margin: -GAP / 2 }}>
          {boxes.map(([title, text]) => (
            <View key={title} style={{ width: `${100 / columns}%`, padding: GAP / 2 }}>
              <Box theme={theme} title={title} text={text} />
            </View>
          ))}
        </View>
      ) : (
        <Missing theme={theme} copy={copy} path="docs/intent.md" create={create} />
      )}
      {decisions.length > 0 ? (
        <Part theme={theme} title="최근 결정">
          <View style={{ paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1 }}>
            {decisions.map(({ title, date, reason }, index) => (
              <View key={`${title}:${index}`} style={{ flexDirection: columns === 2 ? "row" : "column", gap: columns === 2 ? 12 : 2, paddingVertical: 10, borderTopWidth: index === 0 ? 0 : 1, borderColor: colors.border }}>
                <Text style={{ width: columns === 2 ? 84 : undefined, color: colors.foregroundMuted, fontSize: 12, lineHeight: 19, fontVariant: ["tabular-nums"] }}>{date ?? "날짜 없음"}</Text>
                <View style={{ flexShrink: 1, gap: 2 }}>
                  <Text selectable style={{ color: colors.foreground, fontSize: 13, lineHeight: 19, fontWeight: "600" }}>{title}</Text>
                  {reason ? <NoteText theme={theme} text={reason.replace(/[*`]/g, "")} muted lines={3} /> : null}
                </View>
              </View>
            ))}
          </View>
        </Part>
      ) : null}
      {files.length > 0 ? (
        <Part theme={theme} title="원본">
          <View style={row}>
            {files.map((path) => <Source key={path} theme={theme} label={path} onOpen={openFile && (() => openFile(path))} />)}
          </View>
        </Part>
      ) : null}
    </>
  );
}

/** Where the project is among its stages. */
export function RoadmapTab({ theme, copy, width, create, openFile }: TabProps) {
  const roadmap = copy?.docs.roadmap;
  if (!roadmap) return <Missing theme={theme} copy={copy} path="docs/roadmap.md" create={create} />;
  const { stages, sources } = roadmap;
  const across = width >= stages.length * STAGE_MIN;
  return (
    <>
      <Part theme={theme} title="전체 중 지금 어디인가">
        {stages.length === 0 ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{`단계: ${UNWRITTEN}`}</Text> : null}
        <View style={{ flexDirection: across ? "row" : "column", marginTop: 6 }}>
          {stages.map((stage, index) => (
            <StageItem key={`${index}:${stage.name}`} theme={theme} stage={stage} across={across} last={index === stages.length - 1} openFile={openFile} />
          ))}
        </View>
      </Part>
      <Part theme={theme} title="원본">
        <View style={row}>
          {sources.map(({ label, url }) => <Source key={`${label}:${url}`} theme={theme} label={label} onOpen={url ? () => void Linking.openURL(url) : undefined} />)}
          <Source theme={theme} label="docs/roadmap.md" onOpen={openFile && (() => openFile("docs/roadmap.md"))} />
        </View>
      </Part>
    </>
  );
}

function StageItem({ theme, stage, across, last, openFile }: { theme: PluginTheme; stage: Stage; across: boolean; last: boolean; openFile?: (path: string) => void }) {
  const { colors } = theme;
  const { name, state, until, plans } = stage;
  const tone = state === "done" ? colors.statusSuccess : state === "now" ? colors.statusWarning : colors.foregroundMuted;
  const line = state === "done" ? colors.statusSuccess : withAlpha(colors.foregroundMuted, 0.35);
  const progress = progressOf(plans);
  const muted = { color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 } as const;
  return (
    <View style={across ? { flex: 1, minWidth: 0, paddingRight: last ? 0 : 16, gap: 10 } : { flexDirection: "row", gap: 14, paddingBottom: last ? 0 : 22 }}>
      {last ? null : (
        // The line to the next stage, behind the dot.
        <View style={{ position: "absolute", backgroundColor: line, ...(across ? { left: 0, right: 0, top: DOT / 2 - 1.5, height: 3 } : { top: 0, bottom: 0, left: DOT / 2 - 1.5, width: 3 }) }} />
      )}
      <View style={{ width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 3, borderColor: tone, backgroundColor: state === "done" ? tone : colors.surface0 }} />
      <View style={{ gap: 5, ...(across ? null : { flex: 1 }) }}>
        <View style={row}>
          <Text selectable style={{ flexShrink: 1, color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>{name}</Text>
          {state === "now" ? <Mark text="지금" tone={colors.statusWarning} /> : state === "done" ? <Mark text="끝남" tone={colors.statusSuccess} /> : null}
        </View>
        {until || state !== "done" ? <Text selectable style={muted}>{`끝나는 조건: ${until ?? UNWRITTEN}`}</Text> : null}
        {progress ? (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={`${name} 진행률`}
            accessibilityValue={{ min: 0, max: progress.total, now: progress.done }}
            style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <View style={{ flex: 1, height: 7, borderRadius: 4, overflow: "hidden", backgroundColor: withAlpha(colors.foregroundMuted, 0.25) }}>
              <View style={{ width: `${(100 * progress.done) / progress.total}%`, height: "100%", backgroundColor: state === "done" ? colors.statusSuccess : colors.statusWarning }} />
            </View>
            <Text style={{ color: colors.foreground, fontSize: 12, fontVariant: ["tabular-nums"] }}>{`${progress.done} / ${progress.total}`}</Text>
          </View>
        ) : null}
        {plans.map((plan) => <PlanLine key={plan.path} theme={theme} plan={plan} openFile={openFile} />)}
      </View>
    </View>
  );
}

function PlanLine({ theme, plan, openFile }: { theme: PluginTheme; plan: Plan; openFile?: (path: string) => void }) {
  const { colors } = theme;
  const { path, total, problem } = plan;
  const note = problem ? PROBLEM[problem] : total === 0 ? "체크박스 없음" : null;
  const opens = openFile && problem !== "missing" && problem !== "refused";
  const text = (
    <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
      <Text style={{ color: opens ? colors.accent : colors.foregroundMuted }}>{path.split("/").at(-1)}</Text>
      {note ? `  ·  ${note}` : ""}
    </Text>
  );
  return opens ? <Pressable accessibilityRole="link" accessibilityLabel={`${path} 열기`} onPress={() => openFile(path)}>{text}</Pressable> : text;
}
