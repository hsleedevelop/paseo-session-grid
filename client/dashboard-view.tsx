import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { DASHBOARD_PREFERENCES } from "../shared/preferences";
import type { CacheLeft } from "./cache-model";
import { Chip } from "./chip";
import { gitBadges, removal, type GitBadge, type Tone } from "./git-state";
import { useNotes } from "./note-source";
import { projectColor, withAlpha } from "./palette";
import { useHostPins } from "./pin-source";
import { CacheLabel, SessionNotices, stateColor } from "./session-parts";
import type { SessionRow, SessionState } from "./timeline-model";
import type { GitState, Notes } from "../shared/notes";
import { byProject, foldersInUse, isImportant, textParts, todoBoard, type TodoItem, type TodoSection } from "./todo-model";
import { useAppActive } from "./use-app-active";
import { useCacheTimes } from "./use-cache-times";
import { useDevicePreferences } from "./use-device-preferences";
import { useLiveSessions } from "./use-live-sessions";
import { useNow } from "./use-now";

const STATE_TEXT: Partial<Record<SessionState, string>> = { waiting: "승인·답변 대기", error: "오류", running: "실행 중", finished: "안 읽음" };
/** What is not finished yet, by what it takes to go on. */
const OPEN_GROUPS: readonly { section: TodoSection; title: string }[] = [
  { section: "reply", title: "답만 주시면 진행" },
  { section: "self", title: "직접 하실 것" },
  { section: "waiting", title: "기다리는 중" },
  { section: "stuck", title: "이틀 넘게 멈춤" },
];
const DEFAULTS: z.infer<typeof DASHBOARD_PREFERENCES.schema> = { order: "priority", folded: ["stuck", "running", "unwritten"] };
const ORDERS = [["priority", "우선순위"], ["project", "프로젝트별"]] as const;
const COLUMNS = { session: 3, todo: 5, commit: 92, push: 138, folder: 96 } as const;
const CHECK_WIDTH = 20;
/** The width of the button that shows a row in full. */
const MORE_WIDTH = 22;
/** Below this the Git columns move under the text. */
const WIDE = 900;
const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 } as const;

/** Opens the board; hidden while no connected host has notes. */
export function DashboardChip({ theme, onPress }: { theme: PluginTheme; onPress: () => void }) {
  if (!useNotes().available) return null;
  return (
    <Chip
      theme={theme}
      label="Dashboard"
      leading={<Icon name="LayoutDashboard" size={13} color={theme.colors.accent} />}
      selected={false}
      onPress={onPress}
    />
  );
}

interface DashboardViewProps extends Pick<PluginScreenProps, "theme" | "layout" | "navigation"> {
  onShowGrid: () => void;
  onShowProjects: () => void;
  onShowTimeline: () => void;
  onShowPinboard: () => void;
}

/** Every open session in the order to deal with it: before its cache is lost, still unfinished, ready to close. */
export function DashboardView({ theme, layout, navigation, onShowGrid, onShowProjects, onShowTimeline, onShowPinboard }: DashboardViewProps) {
  const { colors } = theme;
  const sessions = useLiveSessions();
  const { hosts, rows, loading, refresh } = sessions;
  const notes = useNotes();
  const pins = useHostPins();
  const appActive = useAppActive();
  const caches = useCacheTimes(appActive);
  const now = useNow(appActive);
  const [{ order, folded }, setPreferences] = useDevicePreferences(DASHBOARD_PREFERENCES, DEFAULTS);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [replying, setReplying] = useState<readonly TodoItem[] | null>(null);
  const [closing, setClosing] = useState<readonly TodoItem[] | null>(null);
  const [width, setWidth] = useState(0);
  const wide = !layout.compact && width >= WIDE;

  const isPinned = ({ hostId, agentId }: SessionRow) => pins.get(hostId)?.has(agentId) ?? false;
  const board = todoBoard(rows, notes, isPinned, ({ agentId }) => caches.live.get(agentId), now);
  const of = (section: TodoSection) => board.get(section) ?? [];
  const unfinished = OPEN_GROUPS.flatMap(({ section }) => of(section));
  const toClose = of("close");
  const inUse = foldersInUse(rows, toClose, notes.git);
  const answerable = [...of("now"), ...unfinished].filter((item) => replyOf(item));
  const answers = answerable.filter((item) => chosen.has(choiceOf(item)));
  const closes = toClose.filter((item) => chosen.has(choiceOf(item)));
  // A session that went on or was archived leaves the selection for good, also when it comes back.
  const selectable = [...answerable, ...toClose].map(choiceOf).join(",");
  useEffect(() => {
    const valid = new Set(selectable.split(","));
    setChosen((all) => ([...all].every((key) => valid.has(key)) ? all : new Set([...all].filter((key) => valid.has(key)))));
  }, [selectable]);

  const choose = (keys: readonly string[], on: boolean) =>
    setChosen((all) => new Set(on ? [...all, ...keys] : [...all].filter((key) => !keys.includes(key))));
  const common = (item: TodoItem) => ({
    theme,
    item,
    cache: caches.live.get(item.row.agentId),
    host: hosts.length > 1 ? (hosts.find((h) => h.serverId === item.row.hostId)?.label ?? item.row.hostId) : null,
    pinned: isPinned(item.row),
    onOpen: navigation ? () => navigation.openAgent({ agentId: item.row.agentId, serverId: item.row.hostId }) : undefined,
  });
  const line = (item: TodoItem, showProject: boolean, closable = false) => (
    <TodoRow
      key={item.row.key}
      {...common(item)}
      git={notes.git[item.row.agentId]}
      inUse={inUse(item.row)}
      showProject={showProject}
      wide={wide}
      chosen={chosen.has(choiceOf(item))}
      onChoose={closable ? notes.closer !== null : replyOf(item) !== ""}
      finished={closable}
      choose={(on) => choose([choiceOf(item)], on)}
      onReply={() => setReplying([item])}
    />
  );
  /** What a header needs to collapse its part. `key` names the part in the saved list. */
  const fold = (key: string) => ({
    expanded: !folded.includes(key),
    onToggle: () => setPreferences({ folded: folded.includes(key) ? folded.filter((other) => other !== key) : [...folded, key] }),
  });
  const action = (label: string, icon: string, onPress: () => void) => (
    <Chip theme={theme} label={label} leading={<Icon name={icon} size={13} color={colors.accent} />} selected={false} onPress={onPress} />
  );
  const muted = { color: colors.foregroundMuted, fontSize: 13 } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View style={[row, { paddingHorizontal: layout.compact ? 12 : 20, paddingTop: 12, paddingBottom: 8 }]}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
          {notes.available ? `요약 확인 ${new Date(notes.updatedAt).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "연결된 Mac에 요약 파일이 없습니다."}
        </Text>
        <View style={[row, { marginLeft: "auto", flexShrink: 1 }]}>
          {action(loading ? "읽는 중…" : "새로고침", "RefreshCw", refresh)}
          {action("Pinboard", "Pin", onShowPinboard)}
          {action("Projects", "Folder", onShowProjects)}
          {action("Timeline", "CalendarClock", onShowTimeline)}
          {action("Show Grid", "LayoutGrid", onShowGrid)}
        </View>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: layout.compact ? 12 : 20, paddingBottom: 32, gap: 26 }}>
        <View style={{ gap: 6 }}>
          <SessionNotices theme={theme} sessions={sessions} host={null} />
          {notes.error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>요약 파일을 읽지 못해 이전 요약을 보여 드립니다.</Text> : null}
        </View>

        <Section theme={theme} step={1} title="캐시가 사라지기 전에" count={of("now").length} {...fold("step1")} color={colors.statusDanger}>
          {of("now").length === 0 ? (
            <Text style={muted}>{loading && rows.length === 0 ? "세션을 읽는 중입니다." : "급한 것이 없습니다."}</Text>
          ) : (
            <Table theme={theme} wide={wide} todo="하실 일">{of("now").map((item) => line(item, true))}</Table>
          )}
        </Section>

        <Section
          theme={theme}
          step={2}
          title="아직 마무리되지 않은 것"
          count={unfinished.length}
          {...fold("step2")}
          color={colors.statusWarning}
          trailing={ORDERS.map(([value, label]) => (
            <Chip key={value} theme={theme} label={label} selected={order === value} onPress={() => setPreferences({ order: value })} />
          ))}
        >
          {unfinished.length === 0 ? (
            <Text style={muted}>모두 마무리됐습니다.</Text>
          ) : (
            <Table theme={theme} wide={wide} todo="하실 일">
              {order === "project"
                ? byProject(unfinished).map(({ project, items }) => (
                    <View key={project}>
                      <GroupHead theme={theme} title={project} count={items.length} dot={projectColor(project)} {...fold(`project:${project}`)} />
                      {folded.includes(`project:${project}`) ? null : items.map((item) => line(item, false))}
                    </View>
                  ))
                : OPEN_GROUPS.map(({ section, title }) => {
                    const items = of(section);
                    if (items.length === 0) return null;
                    return (
                      <View key={section}>
                        <GroupHead theme={theme} title={title} count={items.length} {...fold(section)} />
                        {folded.includes(section) ? null : items.map((item) => line(item, true))}
                      </View>
                    );
                  })}
            </Table>
          )}
        </Section>

        <Section
          theme={theme}
          step={3}
          title="닫을 것"
          count={toClose.length}
          {...fold("step3")}
          color={colors.statusSuccess}
          trailing={
            notes.closer && toClose.length > 0 ? (
              <Chip
                theme={theme}
                label={closes.length === toClose.length ? "선택 풀기" : "모두 선택"}
                selected={false}
                onPress={() => choose(toClose.map(choiceOf), closes.length !== toClose.length)}
              />
            ) : null
          }
        >
          {toClose.length === 0 ? <Text style={muted}>닫을 세션이 없습니다.</Text> : <Table theme={theme} wide={wide} todo="한 일">{toClose.map((item) => line(item, true, true))}</Table>}
        </Section>

        {(["running", "unwritten"] as const).map((section) => {
          const items = of(section);
          if (items.length === 0) return null;
          return (
            <View key={section} style={{ gap: 8 }}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: fold(section).expanded }} onPress={fold(section).onToggle} style={row}>
                <Icon name={fold(section).expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
                <Text style={muted}>{`${section === "running" ? "실행 중" : "요약 전"}  ${items.length}`}</Text>
              </Pressable>
              {fold(section).expanded ? items.map((item) => <SessionLine key={item.row.key} {...common(item)} showProject />) : null}
            </View>
          );
        })}
      </ScrollView>
      {answers.length + closes.length > 0 ? (
        <View style={[row, { gap: 10, paddingHorizontal: 20, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1 }]}>
          <Text style={{ color: colors.foreground, fontSize: 13 }}>{`${answers.length + closes.length}개 선택`}</Text>
          <Pressable accessibilityRole="button" onPress={() => setChosen(new Set())}><Text style={muted}>선택 풀기</Text></Pressable>
          <View style={[row, { marginLeft: "auto", gap: 10 }]}>
            {answers.length > 0 ? <BigButton theme={theme} label={`답 보내기 ${answers.length}개`} onPress={() => setReplying(answers)} /> : null}
            {closes.length > 0 ? <BigButton theme={theme} label={`정리하고 닫기 ${closes.length}개`} onPress={() => setClosing(closes)} /> : null}
          </View>
        </View>
      ) : null}
      {replying ? <ReplyDialog theme={theme} items={replying} onSent={(keys) => choose(keys, false)} onClose={() => setReplying(null)} /> : null}
      {closing && notes.closer ? (
        <CloseDialog theme={theme} items={closing} git={notes.git} inUse={inUse} closer={notes.closer} onSent={(keys) => choose(keys, false)} onClose={() => setClosing(null)} />
      ) : null}
    </View>
  );
}

function Section(props: { theme: PluginTheme; step: number; title: string; count: number; color: string; expanded: boolean; onToggle: () => void; trailing?: ReactNode; children: ReactNode }) {
  const { theme, step, title, count, color, expanded, onToggle, trailing, children } = props;
  return (
    <View style={{ gap: 10 }}>
      <View style={[row, { gap: 10 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${count}`} accessibilityState={{ expanded }} hitSlop={6} onPress={onToggle} style={[row, { gap: 10 }]}>
          <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={16} color={theme.colors.foregroundMuted} />
          <Text style={{ width: 22, height: 22, borderRadius: 11, overflow: "hidden", textAlign: "center", lineHeight: 22, fontSize: 12, fontWeight: "700", color, backgroundColor: withAlpha(color, 0.16) }}>{step}</Text>
          <Text accessibilityRole="header" style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}>
            {title}
            <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "400" }}>{`  ${count}`}</Text>
          </Text>
        </Pressable>
        {expanded && trailing ? <View style={row}>{trailing}</View> : null}
      </View>
      {expanded ? children : null}
    </View>
  );
}

function Table({ theme, wide, todo, children }: { theme: PluginTheme; wide: boolean; todo: string; children: ReactNode }) {
  const { colors } = theme;
  const cell = (style: { flex: number } | { width: number }, text: string) => <Text style={{ ...style, color: colors.foregroundMuted, fontSize: 11 }}>{text}</Text>;
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: "hidden" }}>
      {wide ? (
        <View style={{ flexDirection: "row", gap: 14, paddingHorizontal: 14, paddingVertical: 7 }}>
          <View style={{ width: CHECK_WIDTH }} />
          {cell({ flex: COLUMNS.session }, "세션")}
          {cell({ flex: COLUMNS.todo }, todo)}
          {cell({ width: COLUMNS.commit }, "커밋")}
          {cell({ width: COLUMNS.push }, "push·MR")}
          {cell({ width: COLUMNS.folder }, "worktree")}
          <View style={{ width: MORE_WIDTH }} />
        </View>
      ) : null}
      {children}
    </View>
  );
}

function GroupHead(props: { theme: PluginTheme; title: string; count: number; dot?: string; expanded: boolean; onToggle: () => void }) {
  const { theme, title, count, dot, expanded, onToggle } = props;
  const { colors } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onToggle}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 7, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1 }}
    >
      <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
      <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "600" }}>
        {title}
        <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${count}`}</Text>
      </Text>
    </Pressable>
  );
}

interface ItemProps {
  theme: PluginTheme;
  item: TodoItem;
  cache: CacheLeft | undefined;
  host: string | null;
  pinned: boolean;
  onOpen?: () => void;
}

const nameOf = ({ row, note }: TodoItem) => note?.name || row.title || "이름 없는 세션";
/** A choice belongs to the note it was made for. */
const choiceOf = ({ row, note }: TodoItem) => `${row.key}@${note?.readAt ?? ""}`;
/** The suggested answer while its note still holds. */
const replyOf = ({ note, outdated }: TodoItem) => (note && !outdated ? note.reply : "");

function toneColor({ colors }: PluginTheme, tone: Tone): string {
  return { good: colors.statusSuccess, warn: colors.statusWarning, bad: colors.statusDanger, neutral: colors.foregroundMuted }[tone];
}

function NoteText({ theme, text, muted, lines }: { theme: PluginTheme; text: string; muted?: boolean; lines?: number }) {
  const { colors } = theme;
  return (
    <Text selectable numberOfLines={lines} style={{ color: muted ? colors.foregroundMuted : colors.foreground, fontSize: 13, lineHeight: 20 }}>
      {textParts(text).map((part, index) =>
        part.url ? (
          <Text key={index} accessibilityRole="link" style={{ color: colors.accent }} onPress={() => void Linking.openURL(part.url!)}>{part.text}</Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}

function Badge({ text, color }: { text: string; color: string }) {
  return (
    <Text style={{ color, fontSize: 11, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, overflow: "hidden", backgroundColor: withAlpha(color, 0.14) }}>{text}</Text>
  );
}

function GitCell({ theme, badge }: { theme: PluginTheme; badge: GitBadge | null }) {
  if (!badge) return null;
  const color = toneColor(theme, badge.tone);
  const text = <Text style={{ color, fontSize: 12, lineHeight: 18 }}>{badge.text}</Text>;
  const { url } = badge;
  return url ? <Pressable accessibilityRole="link" accessibilityLabel={`${badge.text}, 브라우저에서 열기`} onPress={() => void Linking.openURL(url)}>{text}</Pressable> : text;
}

/** The session's name, which opens it, and its live status. Lists that are not grouped name the project too. */
function SessionLine({ theme, item, cache, host, pinned, onOpen, showProject }: ItemProps & { showProject: boolean }) {
  const { colors } = theme;
  const { row: session, outdated } = item;
  const state = STATE_TEXT[session.state];
  return (
    <View style={{ gap: 4 }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`${nameOf(item)} 열기`} disabled={!onOpen} onPress={onOpen}>
        {({ hovered }: { pressed: boolean; hovered?: boolean }) => (
          <Text style={{ color: hovered ? colors.accent : colors.foreground, fontSize: 13, lineHeight: 20, fontWeight: "400" }} numberOfLines={2}>{nameOf(item)}</Text>
        )}
      </Pressable>
      <View style={row}>
        {pinned ? <Icon name="Pin" size={11} color={colors.accent} /> : null}
        {showProject ? <Text style={{ color: projectColor(session.project), fontSize: 11 }}>{session.project}</Text> : null}
        {isImportant(item) ? <Badge text="중요" color={colors.statusDanger} /> : null}
        {state ? <Badge text={state} color={stateColor(theme, session.state)} /> : null}
        {outdated && session.state !== "running" ? <Badge text="요약이 오래됨" color={colors.statusWarning} /> : null}
        {host ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{host}</Text> : null}
        {cache ? <CacheLabel theme={theme} cache={cache} /> : null}
      </View>
    </View>
  );
}

/** What to do stands out; the rest is quiet and cut short until the row is opened. */
function TodoRow({ git, inUse, wide, chosen, onChoose, finished, choose, onReply, ...props }: ItemProps & {
  git: GitState | undefined;
  /** Another unfinished session works in the same folder. */
  inUse: boolean;
  showProject: boolean;
  wide: boolean;
  chosen: boolean;
  /** The row can be chosen for the buttons at the bottom. */
  onChoose: boolean;
  finished: boolean;
  choose: (on: boolean) => void;
  onReply: () => void;
}) {
  const { theme, item } = props;
  const { colors } = theme;
  const { row: session, note, outdated } = item;
  const [full, setFull] = useState(false);
  const fresh = note && !outdated ? note : null;
  const reply = replyOf(item);
  const fallback = session.state === "waiting" ? "세션을 열어 승인하거나 답해 주십시오." : session.state === "error" ? "세션을 열어 오류를 확인해 주십시오." : "요약을 준비하고 있습니다.";
  const action = fresh ? fresh.action : fallback;
  // A finished session has nothing to do, so what it did takes that place.
  const detail = fresh ? fresh.todo || fresh.state : (note?.state ?? "");
  const badges = gitBadges(git, finished, inUse);
  const lines = full ? undefined : 2;
  const cells = [[COLUMNS.commit, badges.commit], [COLUMNS.push, badges.push], [COLUMNS.folder, badges.folder]] as const;
  const check = (
    <View style={{ width: CHECK_WIDTH }}>
      {onChoose ? (
        <Pressable accessibilityRole="checkbox" aria-checked={chosen} accessibilityLabel={`${nameOf(item)} 선택`} hitSlop={10} onPress={() => choose(!chosen)} style={{ paddingTop: 2 }}>
          <Icon name={chosen ? "SquareCheckBig" : "Square"} size={16} color={chosen ? colors.accent : colors.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  );
  const more = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={full ? "줄이기" : "전체 보기"}
      accessibilityState={{ expanded: full }}
      hitSlop={8}
      onPress={() => setFull(!full)}
      style={{ width: MORE_WIDTH, height: 20, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name={full ? "ChevronUp" : "ChevronDown"} size={15} color={colors.foregroundMuted} />
    </Pressable>
  );
  const work = (
    <View style={{ gap: 3, ...(wide ? { flex: COLUMNS.todo, minWidth: 0 } : null) }}>
      {action ? <Text selectable style={{ color: colors.foreground, fontSize: 14, lineHeight: 20, fontWeight: "600" }}>{action}</Text> : null}
      {detail ? <NoteText theme={theme} text={detail} muted lines={lines} /> : null}
      {full && fresh?.todo && fresh.state ? <NoteText theme={theme} text={`지금 상태: ${fresh.state}`} muted /> : null}
      {reply ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`답 보내기: ${reply}`} accessibilityHint="보내기 전에 고칠 수 있습니다" onPress={onReply} style={{ flexDirection: "row", gap: 6, marginTop: 2 }}>
          <View style={{ paddingTop: 3 }}><Icon name="MessageCircleReply" size={12} color={colors.accent} /></View>
          <Text numberOfLines={full ? undefined : 1} style={{ flexShrink: 1, color: colors.accent, fontSize: 12, lineHeight: 18 }}>{reply}</Text>
        </Pressable>
      ) : null}
    </View>
  );
  const frame = { flexDirection: "row", gap: wide ? 14 : 10, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderColor: colors.border, backgroundColor: chosen ? withAlpha(colors.accent, 0.07) : undefined } as const;
  if (!wide) {
    return (
      <View style={frame}>
        {check}
        <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
          <SessionLine {...props} />
          {work}
          <View style={[row, { gap: 12 }]}>{cells.map(([size, badge]) => (badge ? <GitCell key={size} theme={theme} badge={badge} /> : null))}</View>
        </View>
        {more}
      </View>
    );
  }
  return (
    <View style={frame}>
      {check}
      <View style={{ flex: COLUMNS.session, minWidth: 0 }}><SessionLine {...props} /></View>
      {work}
      {cells.map(([size, badge]) => <View key={size} style={{ width: size }}><GitCell theme={theme} badge={badge} /></View>)}
      {more}
    </View>
  );
}

function BigButton({ theme, label, disabled, onPress }: { theme: PluginTheme; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, backgroundColor: theme.colors.accent, opacity: disabled ? 0.5 : 1 }}
    >
      <Text style={{ color: theme.colors.accentForeground, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

/** Queued, so a session that started again meanwhile is not interrupted. */
async function sendTo(hostId: string, agentId: string, text: string): Promise<void> {
  // Async, so a host that has just gone fails like any other send.
  await getPaseoClient(hostId).agents.ref(agentId).send(text, { activeTurnBehavior: "queue" });
}

/** The suggested answers, to edit and send together. Nothing is sent before the button here. */
function ReplyDialog({ theme, items, onSent, onClose }: { theme: PluginTheme; items: readonly TodoItem[]; onSent: (keys: string[]) => void; onClose: () => void }) {
  const { colors } = theme;
  // Taken when the dialog opens: a new note must not change a text that is being edited.
  const [drafts, setDrafts] = useState(() => items.map((item) => ({ key: choiceOf(item), row: item.row, name: nameOf(item), todo: item.note?.todo ?? "", text: replyOf(item) })));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const ready = drafts.filter(({ text }) => text.trim() !== "");
  const send = async () => {
    setBusy(true);
    const results = await Promise.allSettled(ready.map(({ row, text }) => sendTo(row.hostId, row.agentId, text.trim())));
    const sent = ready.filter((_, index) => results[index]!.status === "fulfilled").map(({ key }) => key);
    onSent(sent);
    if (sent.length > 0) toast.show(`답 ${sent.length}개를 보냈습니다.`);
    if (sent.length === ready.length) return onClose();
    const failed = results.find((result) => result.status === "rejected");
    toast.error(`${ready.length - sent.length}개를 보내지 못했습니다: ${failed?.reason instanceof Error ? failed.reason.message : "알 수 없는 오류"}`);
    setDrafts((all) => all.filter(({ key }) => !sent.includes(key)));
    setBusy(false);
  };
  return (
    <Modal title={drafts.length === 1 ? `답 보내기: ${drafts[0]!.name}` : `답 보내기 ${drafts.length}개`} open onOpenChange={(next) => (!next && !busy ? onClose() : undefined)}>
      <Modal.Content>
        <View style={{ gap: 16 }}>
          {drafts.map((draft) => (
            <View key={draft.row.key} style={{ gap: 6 }}>
              {drafts.length > 1 ? <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{draft.name}</Text> : null}
              <NoteText theme={theme} text={draft.todo} muted />
              <TextInput
                value={draft.text}
                onChangeText={(text) => setDrafts((all) => all.map((other) => (other.row.key === draft.row.key ? { ...other, text } : other)))}
                multiline
                accessibilityLabel={`보낼 답: ${draft.name}`}
                style={{ minHeight: drafts.length > 1 ? 64 : 110, color: colors.foreground, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, fontSize: 14, lineHeight: 21, textAlignVertical: "top" }}
              />
            </View>
          ))}
        </View>
        {drafts.length > 1 ? <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>비워 두신 것은 보내지 않습니다.</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <BigButton theme={theme} label={busy ? "보내는 중…" : `보내기${ready.length > 1 ? ` ${ready.length}개` : ""}`} disabled={busy || ready.length === 0} onPress={() => void send()} />
        </View>
      </Modal.Content>
    </Modal>
  );
}

const REMOVAL_REQUEST = {
  yes: " · worktree와 로컬 브랜치도 삭제",
  check: " · worktree와 로컬 브랜치는 병합 뒤 추가된 커밋이 없는지 확인한 뒤 삭제",
  no: "",
} as const;

/** Asks the session that tidies up to archive the chosen ones. It checks each again before it deletes anything. */
function CloseDialog({ theme, items, git, inUse, closer, onSent, onClose }: {
  theme: PluginTheme;
  items: readonly TodoItem[];
  git: Notes["git"];
  inUse: (row: SessionRow) => boolean;
  closer: NonNullable<Notes["closer"]>;
  onSent: (keys: string[]) => void;
  onClose: () => void;
}) {
  const { colors } = theme;
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const send = async () => {
    setBusy(true);
    const list = items.map((item) => `- ${nameOf(item)} (${item.row.agentId.slice(0, 8)})${REMOVAL_REQUEST[removal(git[item.row.agentId], inUse(item.row))]}`);
    try {
      await sendTo(closer.hostId, closer.agentId, `아래 ${items.length}개 세션을 정리 절차대로 닫아줘. 닫기 직전에 다시 확인하고, 남은 것이 있으면 닫지 말고 알려줘.\n${list.join("\n")}`);
      onSent(items.map(choiceOf));
      toast.show("정리를 요청했습니다. 결과는 정리를 맡은 세션에 올라옵니다.");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };
  return (
    <Modal title={`정리하고 닫기 ${items.length}개`} open onOpenChange={(next) => (!next && !busy ? onClose() : undefined)}>
      <Modal.Content>
        <View style={{ gap: 10 }}>
          {items.map((item) => {
            const badges = gitBadges(git[item.row.agentId], true, inUse(item.row));
            const removable = removal(git[item.row.agentId], inUse(item.row));
            return (
              <View key={item.row.key} style={{ gap: 2 }}>
                <Text style={{ color: colors.foreground, fontSize: 13 }}>{nameOf(item)}</Text>
                <View style={[row, { gap: 12 }]}>
                  <GitCell theme={theme} badge={badges.commit} />
                  <GitCell theme={theme} badge={badges.push} />
                  {removable === "no" ? null : <Text style={{ color: colors.statusWarning, fontSize: 12 }}>{removable === "yes" ? "worktree·로컬 브랜치 삭제" : "worktree·로컬 브랜치는 확인 후 삭제"}</Text>}
                </View>
              </View>
            );
          })}
        </View>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 }}>정리를 맡은 세션이 하나씩 다시 확인한 뒤 보관합니다. 남은 것이 있으면 닫지 않고 알려 드립니다.</Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <BigButton theme={theme} label={busy ? "요청하는 중…" : "정리 요청"} disabled={busy} onPress={() => void send()} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
