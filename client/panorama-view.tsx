import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { Fragment, useMemo, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Chip } from "./chip";
import { NoteText } from "./dashboard-view";
import { useNotes } from "./note-source";
import { projectColor, withAlpha } from "./palette";
import { BlueprintTab, CreatePanoramaChip, Mark, Part, RoadmapTab } from "./panorama-docs-view";
import { copyFinder, detailOf, draftSession, needsReview, projectFinder, projectSnapshot, type Lane, type Snapshot, type Step, type StepState } from "./panorama-model";
import { openProjectFile, useProjectCopies } from "./panorama-source";
import { useHostPins } from "./pin-source";
import { SessionNotices } from "./session-parts";
import type { SessionRow } from "./timeline-model";
import { actionOf, nameOf, textParts, todoBoard, type TodoItem } from "./todo-model";
import { useAppActive } from "./use-app-active";
import { useCacheTimes } from "./use-cache-times";
import { useLiveSessions } from "./use-live-sessions";
import { useNow } from "./use-now";

const STATE_TEXT: Record<StepState, string> = {
  approval: "승인·답변 대기",
  error: "오류",
  mine: "내 차례",
  conflict: "충돌",
  waiting: "기다리는 중",
  running: "실행 중",
  same: "다른 세션에서 처리",
  done: "끝남",
  later: "그다음",
};
/** What the head counts, with the states that make it up. */
const COUNTS: readonly { label: string; states: readonly StepState[] }[] = [
  { label: "내 차례", states: ["approval", "error", "mine"] },
  { label: "충돌", states: ["conflict"] },
  { label: "실행 중", states: ["running"] },
  { label: "기다리는 중", states: ["waiting"] },
];
const LANE_NAME = 170;
/** The narrowest box that still reads well; lanes that do not fit run down instead. */
const STEP_MIN = 180;
const STEP_MAX = 340;
const ARROW = 28;
const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 } as const;

function toneOf({ colors }: PluginTheme, state: StepState): string {
  switch (state) {
    case "approval":
    case "mine":
      return colors.statusWarning;
    case "error":
    case "conflict":
      return colors.statusDanger;
    case "running":
      return colors.accent;
    case "done":
      return colors.statusSuccess;
    default:
      return colors.foregroundMuted;
  }
}

const TABS = ["Blueprint", "Roadmap", "Snapshot"] as const;
type Tab = (typeof TABS)[number];

interface PanoramaViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation"> {
  project: string;
  onShowProjects: () => void;
}

/** One project on one page: why it exists, where it is among its stages, and where to start again. */
export function PanoramaView({ theme, layout, navigation, project, onShowProjects }: PanoramaViewProps) {
  const { colors } = theme;
  const sessions = useLiveSessions();
  const { hosts, rows, loading } = sessions;
  const notes = useNotes();
  const pins = useHostPins();
  const appActive = useAppActive();
  const caches = useCacheTimes(appActive);
  const { copies, hostIds: readHostIds } = useProjectCopies(appActive);
  const now = useNow(appActive);
  const [width, setWidth] = useState(0);
  const [tab, setTab] = useState<Tab>("Snapshot");

  const belongs = useMemo(() => projectFinder(rows, notes)(project), [rows, notes, project]);
  const isPinned = ({ hostId, agentId }: SessionRow) => pins.get(hostId)?.has(agentId) ?? false;
  const board = todoBoard(rows, notes, isPinned, ({ agentId }) => caches.live.get(agentId), now);
  const snapshot = projectSnapshot(board, notes, belongs);
  const { lanes, finished, unwritten } = snapshot;
  const shown = new Set([...lanes.flatMap(({ steps }) => steps.map(({ item }) => item)), ...finished, ...unwritten].map(({ row: session }) => session.hostId));
  // A lane can hold sessions of other projects that this one waits for.
  const states = lanes.flatMap(({ steps }) => steps.filter(({ item }) => belongs(item.row)).map(({ state }) => state));
  const open = ({ row: { agentId, hostId } }: TodoItem) => (navigation ? () => navigation.openAgent({ agentId, serverId: hostId }) : undefined);

  const copy = useMemo(() => copyFinder(copies, rows, notes.git)(project), [copies, rows, notes, project]);
  const { intent = null, roadmap = null } = copy?.docs ?? {};
  const document = tab === "Blueprint" ? intent : tab === "Roadmap" ? roadmap : null;
  const draft = intent?.draft || roadmap?.draft;
  const stages = roadmap?.stages.filter(({ state }) => state === "now").map(({ name }) => name) ?? [];
  const drafting = copy && draftSession(rows, copy);
  const create = copy ? <CreatePanoramaChip theme={theme} navigation={navigation} copy={copy} drafting={drafting} hosts={hosts} readHostIds={readHostIds} /> : null;
  /** A workspace of the project on the documents' Mac, to open its files in. */
  const workspaceId = copy && rows.find((session) => session.hostId === copy.hostId && session.project === copy.name && session.workspaceId && session.state !== "archived")?.workspaceId;
  const openFile = navigation && copy && workspaceId
    ? (path: string) => {
        openProjectFile(copy, workspaceId, path);
        navigation.openWorkspace({ workspaceId, serverId: copy.hostId });
      }
    : undefined;

  const hostNames = (ids: ReadonlySet<string>) => hosts.filter(({ serverId }) => ids.has(serverId)).map(({ label }) => label).join(", ");
  const source = tab === "Snapshot"
    ? [hostNames(shown), notes.available && `요약 확인 ${new Date(notes.updatedAt).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}`]
    : [copy && hostNames(new Set([copy.hostId])), document && (document.draft ? "초안, 확인 전" : document.checkedOn ? `확인 ${document.checkedOn}` : "확인 날짜 없음")];
  const padding = layout.compact ? 12 : 20;
  const inner = width - 2 * padding;
  const empty = !notes.available
    ? "연결된 Mac에 요약 파일이 없습니다."
    : loading && shown.size === 0
      ? "세션을 읽는 중입니다."
      : "진행 중인 일이 없습니다.";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding, paddingBottom: 32, gap: 20 }}>
        <View style={{ gap: 10 }}>
          <View style={row}>
            <Chip theme={theme} label="Projects" leading={<Icon name="ArrowLeft" size={13} color={colors.accent} />} selected={false} onPress={onShowProjects} />
          </View>
          <View style={row}>
            <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: projectColor(project) }} />
            <Text accessibilityRole="header" style={{ flexShrink: 1, color: colors.foreground, fontSize: 21, fontWeight: "600" }}>{project}</Text>
            {draft ? <Mark text="Draft" tone={colors.statusWarning} /> : null}
            {roadmap && needsReview(roadmap, now) ? <Mark text="Needs review" tone={colors.statusDanger} /> : null}
            {COUNTS.map(({ label, states: counted }) => {
              const count = states.filter((state) => counted.includes(state)).length;
              return count > 0 ? <Mark key={label} text={`${label} ${count}`} tone={toneOf(theme, counted[0]!)} /> : null;
            })}
          </View>
          {intent ? (
            <Text selectable style={{ color: intent.line ? colors.foreground : colors.foregroundMuted, fontSize: 15, lineHeight: 22 }}>
              {intent.line?.replace(/[*`]/g, "") ?? "목표: 작성 필요"}
            </Text>
          ) : null}
          {roadmap ? (
            <Text style={{ color: colors.foreground, fontSize: 13 }}>
              {"지금 단계: "}
              <Text style={{ fontWeight: "600" }}>{stages.join(", ") || "작성 필요"}</Text>
            </Text>
          ) : null}
          <View style={row}>
            <Text style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 12 }}>{source.filter(Boolean).join("  ·  ")}</Text>
            {draft && drafting ? create : null}
          </View>
          <SessionNotices theme={theme} sessions={sessions} host={null} />
          {notes.error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>요약 파일을 읽지 못해 이전 요약을 보여 드립니다.</Text> : null}
          <View accessibilityRole="tablist" style={[row, { marginTop: 4 }]}>
            {TABS.map((name) => <Chip key={name} theme={theme} role="tab" label={name} selected={name === tab} onPress={() => setTab(name)} />)}
          </View>
        </View>

        {tab === "Blueprint" ? <BlueprintTab theme={theme} copy={copy} width={inner} create={create} openFile={openFile} /> : null}
        {tab === "Roadmap" ? <RoadmapTab theme={theme} copy={copy} width={inner} create={create} openFile={openFile} /> : null}
        {tab === "Snapshot" ? <SnapshotTab theme={theme} snapshot={snapshot} empty={empty} width={inner} open={open} belongs={belongs} /> : null}
      </ScrollView>
    </View>
  );
}

/** Where to start again, and what waits for what. */
function SnapshotTab({ theme, snapshot, empty, width, open, belongs }: {
  theme: PluginTheme;
  snapshot: Snapshot;
  empty: string;
  width: number;
  open: (item: TodoItem) => (() => void) | undefined;
  belongs: (row: SessionRow) => boolean;
}) {
  const { resume, lanes, finished, unwritten } = snapshot;
  return (
    <>
      {resume ? <Resume theme={theme} item={resume} onOpen={open(resume)} /> : null}

      <Part theme={theme} title="일의 흐름">
        {lanes.length === 0 ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{empty}</Text> : null}
        <View>
          {lanes.map((lane, index) => <LaneRow key={lane.key} theme={theme} lane={lane} first={index === 0} width={width} open={open} belongs={belongs} />)}
        </View>
      </Part>

      {finished.length > 0 ? <Names theme={theme} title="닫을 것" items={finished} open={open} /> : null}
      {unwritten.length > 0 ? <Names theme={theme} title="요약 전" items={unwritten} open={open} /> : null}
    </>
  );
}

function Resume({ theme, item, onOpen }: { theme: PluginTheme; item: TodoItem; onOpen?: () => void }) {
  const { colors } = theme;
  const detail = detailOf(item);
  return (
    <View style={{ gap: 6, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.statusWarning, backgroundColor: withAlpha(colors.statusWarning, 0.1) }}>
      <Text style={{ color: colors.statusWarning, fontSize: 12, fontWeight: "600" }}>여기서 다시 시작</Text>
      <Text selectable style={{ color: colors.foreground, fontSize: 17, lineHeight: 25, fontWeight: "600" }}>{actionOf(item)}</Text>
      {detail ? <NoteText theme={theme} text={detail} /> : null}
      <View style={[row, { marginTop: 4 }]}>
        {onOpen ? <Chip theme={theme} label="Open Session" leading={<Icon name="ArrowRight" size={13} color={colors.accent} />} selected={false} onPress={onOpen} /> : null}
        <Text style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 12 }}>{nameOf(item)}</Text>
      </View>
    </View>
  );
}

function LaneRow({ theme, lane, first, width, open, belongs }: {
  theme: PluginTheme;
  lane: Lane;
  first: boolean;
  width: number;
  open: (item: TodoItem) => (() => void) | undefined;
  belongs: (row: SessionRow) => boolean;
}) {
  const { colors } = theme;
  const { mr, name, steps } = lane;
  const across = width >= LANE_NAME + steps.length * (STEP_MIN + ARROW);
  // Without a title of its own, a request goes by its session's name, which often has the number.
  const numbered = mr !== null && new RegExp(`${mr.label}(?!\\d)`).test(name);
  const title = (
    <Text numberOfLines={3} style={{ color: numbered ? colors.accent : colors.foreground, fontSize: 13, lineHeight: 19, fontWeight: "600" }}>
      {mr && !numbered ? <Text style={{ color: colors.accent }}>{`${mr.label}  `}</Text> : null}
      {name}
    </Text>
  );
  return (
    <View style={{ flexDirection: across ? "row" : "column", gap: across ? 14 : 8, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderColor: colors.border }}>
      <View style={across ? { width: LANE_NAME, justifyContent: "center" } : null}>
        {mr ? <Pressable accessibilityRole="link" accessibilityLabel={`${mr.label}, 브라우저에서 열기`} onPress={() => void Linking.openURL(mr.url)}>{title}</Pressable> : title}
      </View>
      <View style={{ flexDirection: across ? "row" : "column", ...(across ? { flex: 1 } : null) }}>
        {steps.map((step, index) => {
          const { follows } = step;
          // Whose work it is, when neither the lane's name nor a box before it says so.
          const session = nameOf(step.item) !== name && steps.findIndex(({ item }) => item === step.item) === index ? nameOf(step.item) : null;
          const other = belongs(step.item.row) ? null : step.item.row.project;
          return (
            <Fragment key={step.key}>
              {index > 0 ? (
                <View style={{ alignItems: "center", justifyContent: "center", ...(across ? { width: follows ? ARROW : 10 } : { height: follows ? 24 : 8 }) }}>
                  {follows ? <Icon name={across ? "ArrowRight" : "ArrowDown"} size={15} color={colors.foregroundMuted} /> : null}
                </View>
              ) : null}
              <StepBox theme={theme} step={step} across={across} mr={mr?.label} note={[session, other].filter(Boolean).join("  ·  ")} onOpen={open(step.item)} />
            </Fragment>
          );
        })}
      </View>
    </View>
  );
}

function StepBox({ theme, step, mr, across, note, onOpen }: { theme: PluginTheme; step: Step; mr?: string; across: boolean; note: string; onOpen?: () => void }) {
  const { colors } = theme;
  const { item, state, title, detail } = step;
  const tone = toneOf(theme, state);
  // The box can be about something else than the change request that has the conflict.
  const label = state === "conflict" && mr ? `${mr} ${STATE_TEXT.conflict}` : STATE_TEXT[state];
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${label}, ${title}, ${nameOf(item)} 열기`}
      disabled={!onOpen}
      onPress={onOpen}
      style={(press) => ({
        gap: 2,
        paddingHorizontal: 11,
        paddingVertical: 9,
        borderRadius: 10,
        borderWidth: 1,
        borderStyle: state === "later" ? "dashed" : "solid",
        borderColor: withAlpha(tone, 0.6),
        backgroundColor: withAlpha(tone, press.pressed || (press as { hovered?: boolean }).hovered ? 0.2 : 0.09),
        ...(across ? { flex: 1, minWidth: 0, maxWidth: STEP_MAX } : null),
      })}
    >
      <Text style={{ color: tone, fontSize: 11, fontWeight: "600" }}>{label}</Text>
      <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 19, fontWeight: "600" }}>{title}</Text>
      {detail ? (
        <Text numberOfLines={2} style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>{textParts(detail).map(({ text }) => text).join("")}</Text>
      ) : null}
      {note && note !== title ? <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 11, marginTop: 2 }}>{note}</Text> : null}
    </Pressable>
  );
}

function Names({ theme, title, items, open }: { theme: PluginTheme; title: string; items: readonly TodoItem[]; open: (item: TodoItem) => (() => void) | undefined }) {
  return (
    <Part theme={theme} title={`${title}  ${items.length}`}>
      <View style={row}>
        {items.map((item) => <Chip key={item.row.key} theme={theme} label={nameOf(item)} selected={false} disabled={!open(item)} onPress={() => open(item)?.()} />)}
      </View>
    </Part>
  );
}
