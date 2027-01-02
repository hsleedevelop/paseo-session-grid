import type { PluginTheme } from "@getpaseo/plugin";
import { getPaseoClient, type PluginScreenProps } from "@getpaseo/plugin/client";
import { copyText, Icon, Modal, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { z } from "zod";
import { DASHBOARD_PREFERENCES } from "../shared/preferences";
import type { CacheLeft } from "./cache-model";
import { Chip } from "./chip";
import { fillComposer } from "./composer-source";
import { STATUS_LABEL } from "./filters";
import { gitBadges, removal, type GitBadge, type Tone } from "./git-state";
import { useLastReply } from "./last-reply";
import { useNotes } from "./note-source";
import { projectColor, withAlpha } from "./palette";
import { useHostPins } from "./pin-source";
import { RunningSessions } from "./running-sessions";
import { CacheLabel, SessionNotices, stateColor } from "./session-parts";
import { shared } from "./shared-state";
import { StatusRing } from "./tile";
import type { SessionRow, SessionState } from "./timeline-model";
import type { GitState, Notes } from "../shared/notes";
import { awaitsUser, buildThreads, intoColumns, isSameRequest, matches, type Flag, type Member, type Thread } from "./threads";
import { actionOf, cleanupEnded, foldersInUse, isImportant, nameOf, shortTime, textParts, titleBeside, todoBoard, type CleanupRequest, type TodoItem, type TodoSection } from "./todo-model";
import { useAppActive } from "./use-app-active";
import { useCacheTimes } from "./use-cache-times";
import { useDevicePreferences } from "./use-device-preferences";
import { useLiveSessions } from "./use-live-sessions";
import { useNow } from "./use-now";

const STATE_TEXT: Partial<Record<SessionState, string>> = { waiting: "승인·답변 대기", error: "오류", running: "실행 중" };
/** What is not finished yet, by what it takes to go on. */
const OPEN_GROUPS: readonly { section: TodoSection; title: string }[] = [
  { section: "reply", title: "답만 주시면 진행" },
  { section: "self", title: "직접 하실 것" },
  { section: "waiting", title: "기다리는 중" },
  { section: "stuck", title: "이틀 넘게 멈춤" },
];
const DEFAULTS: z.infer<typeof DASHBOARD_PREFERENCES.schema> = {
  order: "priority",
  layout: "cards",
  folded: ["stuck", "running", "unwritten"],
  closedFolded: [],
  host: null,
  project: null,
  flags: [],
};
const NO_FILTERS = { host: null, project: null, flags: [] };
const FLAGS: readonly (readonly [Flag, string])[] = [
  ["unread", "Unread"],
  ["important", "Important"],
  ["pinned", "Pinned"],
  ["uncommitted", "Uncommitted"],
  ["unpushed", "Unmerged"],
  ["closed", STATUS_LABEL.closed],
];
/** The parts that collapse from their title; the groups inside step 2 keep their own state. */
const SECTION_KEYS = ["approval", "running", "step1", "step2", "step3", "cleaning", "unwritten"];
/** Between two turns the tidying session looks done for a moment. */
const CLEANUP_SETTLE_MS = 5_000;
const PROJECT_CHIPS = 8;
/** Thread cards stand side by side from this width. */
const TWO_COLUMNS = 1080;
/** Running cards are shorter, so three fit. */
const THREE_COLUMNS = 1280;
const ORDERS = [["priority", "Priority"], ["project", "By project"]] as const;
const COLUMNS = { session: 3, todo: 5, commit: 92, push: 138, folder: 96 } as const;
const CHECK_WIDTH = 20;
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
  const [{ order, layout: shape, folded: usualFolds, closedFolded, ...filters }, setPreferences] = useDevicePreferences(DASHBOARD_PREFERENCES, DEFAULTS);
  const closedOnly = filters.flags.includes("closed");
  // Closed sessions are mostly in the parts that start collapsed, so their filter starts with every part open and has its own list.
  const folded = closedOnly ? closedFolded : usualFolds;
  const setFolded = (keys: string[]) => setPreferences(closedOnly ? { closedFolded: keys } : { folded: keys });
  const [query, setQuery] = useState("");
  const [allProjects, setAllProjects] = useState(false);
  /** Answers sent from here, until the session has a new note: a second press must not send them again. */
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [replying, setReplying] = useState<readonly TodoItem[] | null>(null);
  const [closing, setClosing] = useState<readonly TodoItem[] | null>(null);
  const [cleanups, setCleanups] = useState(shared.cleanups);
  const changeCleanups = (edit: (all: Map<string, CleanupRequest>) => void) => {
    const next = new Map(shared.cleanups);
    edit(next);
    shared.cleanups = next;
    setCleanups(next);
  };
  const [width, setWidth] = useState(0);
  const wide = !layout.compact && width >= WIDE;

  const isPinned = ({ hostId, agentId }: SessionRow) => pins.get(hostId)?.has(agentId) ?? false;
  const hostLabel = (hostId: string) => hosts.find((h) => h.serverId === hostId)?.label ?? hostId;
  const boardOf = (allClosed: boolean) => todoBoard(rows, notes, isPinned, ({ agentId }) => caches.live.get(agentId), now, allClosed);
  const board = boardOf(closedOnly);
  const factsOf = ({ row: session, note, outdated }: TodoItem) => {
    const badges = gitBadges(notes.git[session.agentId]);
    const git = notes.git[session.agentId];
    const flags: (Flag | false)[] = [
      session.state === "finished" && "unread",
      note !== null && !outdated && note.important && "important",
      isPinned(session) && "pinned",
      session.closed && "closed",
      git?.isGit === true && git.worktree && git.dirty === true && "uncommitted",
      git?.isGit === true && git.pr?.state !== "merged" && (git.remote === null || git.unpushed > 0 || git.pr?.state === "open" || (git.worktree && git.ahead > 0)) && "unpushed",
    ];
    return {
      row: session,
      words: [note?.name, session.title, session.project, session.workspace, session.branch, note?.action, note?.todo, note?.state, note?.reply, badges.commit?.text, badges.push?.text, ...(git?.isGit && git.pr ? [git.pr.title, `!${git.pr.number} #${git.pr.number}`] : []), note?.target ? `${note.target} !${note.target.split(" ").at(-1)} #${note.target.split(" ").at(-1)}` : null],
      flags: new Set(flags.filter((flag) => flag !== false)),
    };
  };
  const chosenHost = filters.host !== null && hosts.some((h) => h.serverId === filters.host) ? filters.host : null;
  const filter = { ...filters, host: chosenHost, query: query.trim() };
  const filtered = filter.query !== "" || chosenHost !== null || filter.project !== null || filter.flags.length > 0;
  const found = (item: TodoItem, ignore: Partial<typeof filter> = {}) => matches(factsOf(item), { ...filter, ...ignore });
  const of = (section: TodoSection) => (board.get(section) ?? []).filter((item) => found(item));
  const allThreads = buildThreads(board, notes);
  // A thread stays whole when one of its sessions is found, so its order can still be read.
  const threads = allThreads.filter(({ members }) => members.some(({ item }) => found(item)));
  const awaiting = threads.filter(awaitsUser);
  const urgent = threads.filter((thread) => thread.section === "now" && !awaitsUser(thread));
  const unfinished = threads.filter(({ section }) => section !== "now");
  const isCleaning = ({ row: session }: TodoItem) => cleanups.has(session.key);
  const toClose = of("close").filter((item) => !isCleaning(item));
  const cleaning = of("close").filter(isCleaning);
  const allShownChosen = toClose.every((item) => chosen.has(choiceOf(item)));
  const inUse = foldersInUse(rows, board.get("close") ?? [], notes.git);
  const everyItem = [...board.values()].flat();
  const withClosed = closedOnly ? everyItem : [...boardOf(true).values()].flat();
  const shownProjects = [...new Set([...everyItem.map((item) => item.row.project), ...(filter.project === null ? [] : [filter.project])])]
    .map((name) => ({ name, count: everyItem.filter((item) => item.row.project === name && found(item, { project: null })).length }))
    .filter(({ name, count }) => count > 0 || name === filter.project)
    // The chosen one stays in view.
    .sort((left, right) => Number(right.name === filter.project) - Number(left.name === filter.project) || right.count - left.count || left.name.localeCompare(right.name));
  const isSent = (item: TodoItem) => sent.has(choiceOf(item));
  // From everything, not only what the filters show, so sessions can be chosen with one filter after another.
  const answerable = allThreads.flatMap(({ members }) => members.filter(({ role, item }) => role === "own" && replyOf(item) && !isSent(item)).map(({ item }) => item));
  const closable = (board.get("close") ?? []).filter((item) => !isCleaning(item));
  const answers = answerable.filter((item) => chosen.has(choiceOf(item)));
  const closes = closable.filter((item) => chosen.has(choiceOf(item)));
  // A session that went on or was archived leaves the selection for good, also when it comes back.
  const selectable = [...answerable, ...closable].map(choiceOf).join(",");
  useEffect(() => {
    const valid = new Set(selectable.split(","));
    setChosen((all) => ([...all].every((key) => valid.has(key)) ? all : new Set([...all].filter((key) => valid.has(key)))));
  }, [selectable]);
  const endedCleanups = [...cleanups].filter(([, request]) => cleanupEnded(request, rows.find(({ key }) => key === request.closer), now)).map(([key]) => key).join(",");
  useEffect(() => {
    if (!endedCleanups) return;
    const timer = setTimeout(() => changeCleanups((all) => endedCleanups.split(",").forEach((key) => all.delete(key))), CLEANUP_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [endedCleanups]);
  const startCleanup = (items: readonly TodoItem[], { hostId, agentId }: NonNullable<Notes["closer"]>) => {
    const closer = `${hostId}/${agentId}`;
    const request = { closer, closerAt: rows.find(({ key }) => key === closer)?.at ?? null, sentAt: Date.now() };
    changeCleanups((all) => items.forEach((item) => all.set(item.row.key, request)));
    choose(items.map(choiceOf), false);
  };

  const choose = (keys: readonly string[], on: boolean) =>
    setChosen((all) => new Set(on ? [...all, ...keys] : [...all].filter((key) => !keys.includes(key))));
  const common = (item: TodoItem) => ({
    theme,
    item,
    cache: caches.live.get(item.row.agentId),
    host: hosts.length > 1 ? hostLabel(item.row.hostId) : null,
    pinned: isPinned(item.row),
    now,
    onOpen: navigation ? () => navigation.openAgent({ agentId: item.row.agentId, serverId: item.row.hostId }) : undefined,
  });
  const threadProps = (thread: Thread) => ({
    theme,
    thread,
    git: notes.git,
    propsOf: common,
    isChosen: (item: TodoItem) => chosen.has(choiceOf(item)),
    choose: (item: TodoItem, on: boolean) => choose([choiceOf(item)], on),
    isSent,
    onSent: (item: TodoItem) => setSent((all) => new Set([...all, choiceOf(item)])),
  });
  const threadList = (list: readonly Thread[]) =>
    shape === "list" ? (
      <RowTable theme={theme} wide={wide} text="하실 일">
        {list.map((thread) => <ThreadLines key={thread.key} {...threadProps(thread)} wide={wide} />)}
      </RowTable>
    ) : (
      <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
        {intoColumns(list, !layout.compact && width >= TWO_COLUMNS ? 2 : 1, ({ members, mr }) => members.length + (mr ? 0.5 : 0) + 0.3).map((column, index) => (
          <View key={index} style={{ flex: 1, minWidth: 0, gap: 12 }}>
            {column.map((thread) => <ThreadCard key={thread.key} {...threadProps(thread)} />)}
          </View>
        ))}
      </View>
    );
  /** What a header needs to collapse its part. `key` names the part in the saved list. */
  const fold = (key: string) => ({
    expanded: !folded.includes(key),
    onToggle: () => setFolded(folded.includes(key) ? folded.filter((other) => other !== key) : [...folded, key]),
  });
  const action = (label: string, icon: string, onPress: () => void) => (
    <Chip theme={theme} label={label} leading={<Icon name={icon} size={13} color={colors.accent} />} selected={false} onPress={onPress} />
  );
  const muted = { color: colors.foregroundMuted, fontSize: 13 } as const;
  const projectOf = ({ members }: Thread) => members[0]!.item.row.project;
  const groups: { key: string; title: string; dot?: string; list: Thread[] }[] =
    order === "project"
      ? [...new Set(unfinished.map(projectOf))].map((name) => ({ key: `project:${name}`, title: name, dot: projectColor(name), list: unfinished.filter((thread) => projectOf(thread) === name) }))
      : OPEN_GROUPS.map(({ section, title }) => ({ key: section, title, list: unfinished.filter((thread) => thread.section === section) })).filter(({ list }) => list.length > 0);

  const running = of("running");
  const unwritten = of("unwritten");
  // A part that is not on screen must not keep the button on "Collapse all".
  const hiddenParts = [awaiting.length === 0 && "approval", running.length === 0 && "running", cleaning.length === 0 && "cleaning", unwritten.length === 0 && "unwritten"];
  const anyOpen = SECTION_KEYS.some((key) => !folded.includes(key) && !hiddenParts.includes(key));

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View style={[row, { paddingHorizontal: layout.compact ? 12 : 20, paddingTop: 12, paddingBottom: 8 }]}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>
          {notes.available ? `요약 확인 ${new Date(notes.updatedAt).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "연결된 Mac에 요약 파일이 없습니다."}
        </Text>
        <View style={[row, { marginLeft: "auto", flexShrink: 1 }]}>
          {action(loading ? "Loading…" : "Refresh", "RefreshCw", refresh)}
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
          <View style={row}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search names, to-dos, MR numbers, branches…"
              placeholderTextColor={colors.foregroundMuted}
              accessibilityLabel="Search the dashboard"
              autoCorrect={false}
              autoCapitalize="none"
              style={{ flexGrow: 1, flexBasis: layout.compact ? "100%" : 240, maxWidth: layout.compact ? undefined : 420, color: colors.foreground, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, fontSize: 13 }}
            />
            {hosts.length > 1
              ? hosts.map(({ serverId, label }) => (
                  <Chip key={serverId} theme={theme} label={label} count={everyItem.filter((item) => item.row.hostId === serverId && found(item, { host: null })).length} selected={chosenHost === serverId} onPress={() => setPreferences({ host: chosenHost === serverId ? null : serverId })} />
                ))
              : null}
            {FLAGS.map(([flag, label]) => {
              const on = filter.flags.includes(flag);
              const others = filter.flags.filter((other) => other !== flag);
              const count = (flag === "closed" ? withClosed : everyItem).filter((item) => found(item, { flags: [...others, flag] })).length;
              // One that finds nothing only takes room, unless it is on and has to be turned off.
              if (count === 0 && !on) return null;
              const look = flag === "closed" ? { leading: <Icon name="History" size={12} color={stateColor(theme, "archived")} />, tint: stateColor(theme, "archived") } : {};
              const toggle = () => setPreferences({ flags: on ? others : [...others, flag], ...(flag === "closed" ? { closedFolded: [] } : {}) });
              return <Chip key={flag} theme={theme} label={label} count={count} selected={on} {...look} onPress={toggle} />;
            })}
            {shape === "cards"
              ? action("Show list", "Rows3", () => setPreferences({ layout: "list" }))
              : action("Show cards", "LayoutGrid", () => setPreferences({ layout: "cards" }))}
            {anyOpen
              ? action("Collapse all", "ChevronsDownUp", () => setFolded([...new Set([...folded, ...SECTION_KEYS])]))
              : action("Expand all", "ChevronsUpDown", () => setFolded([]))}
            {filtered ? action("Clear filters", "X", () => { setQuery(""); setPreferences(NO_FILTERS); }) : null}
          </View>
          <View style={row}>
            {shownProjects.slice(0, allProjects ? undefined : PROJECT_CHIPS).map(({ name, count }) => (
              <Chip key={name} theme={theme} label={name} count={count} dotColor={projectColor(name)} tint={projectColor(name)} selected={filter.project === name} onPress={() => setPreferences({ project: filter.project === name ? null : name })} />
            ))}
            {shownProjects.length > PROJECT_CHIPS ? <Chip theme={theme} label={allProjects ? "Show less" : `+${shownProjects.length - PROJECT_CHIPS} more`} selected={false} onPress={() => setAllProjects(!allProjects)} /> : null}
          </View>
        </View>

        {awaiting.length > 0 ? (
          <Section theme={theme} mark={<StatusRing color={stateColor(theme, "waiting")} filled motion="pulse" />} title={STATE_TEXT.waiting!} count={awaiting.length} {...fold("approval")} color={stateColor(theme, "waiting")}>
            {threadList(awaiting)}
          </Section>
        ) : null}

        {running.length > 0 ? (
          <Section theme={theme} mark={<StatusRing color={stateColor(theme, "running")} filled motion="spin" />} title="실행 중" count={running.length} {...fold("running")} color={stateColor(theme, "running")}>
            <RunningSessions
              theme={theme}
              sessions={running.map((item) => ({ ...common(item), session: item.row, name: nameOf(item), title: titleBeside(item) }))}
              columns={layout.compact || width < WIDE ? 1 : width >= THREE_COLUMNS ? 3 : 2}
              list={shape === "list"}
              active={appActive}
              now={now}
            />
          </Section>
        ) : null}

        <Section theme={theme} mark={1} title="캐시가 사라지기 전에" count={urgent.length} {...fold("step1")} color={colors.statusDanger}>
          {urgent.length === 0 ? (
            <Text style={muted}>{loading && rows.length === 0 ? "세션을 읽는 중입니다." : filtered ? "찾는 것이 없습니다." : "급한 것이 없습니다."}</Text>
          ) : (
            threadList(urgent)
          )}
        </Section>

        <Section
          theme={theme}
          mark={2}
          title="아직 마무리되지 않은 것"
          count={unfinished.length}
          {...fold("step2")}
          color={colors.statusWarning}
          trailing={ORDERS.map(([value, label]) => (
            <Chip key={value} theme={theme} label={label} selected={order === value} onPress={() => setPreferences({ order: value })} />
          ))}
        >
          {unfinished.length === 0 ? <Text style={muted}>{filtered ? "찾는 것이 없습니다." : "모두 마무리됐습니다."}</Text> : null}
          {groups.map(({ key, title, dot, list }) => (
            <View key={key} style={{ gap: 10 }}>
              <GroupHead theme={theme} title={title} count={list.length} dot={dot} {...fold(key)} />
              {folded.includes(key) ? null : threadList(list)}
            </View>
          ))}
        </Section>

        <Section
          theme={theme}
          mark={3}
          title="닫을 것"
          count={toClose.length}
          {...fold("step3")}
          color={colors.statusSuccess}
          trailing={
            notes.closer && toClose.length > 0 ? (
              <Chip
                theme={theme}
                label={allShownChosen ? "Deselect all" : "Select all"}
                selected={false}
                onPress={() => choose(toClose.map(choiceOf), !allShownChosen)}
              />
            ) : null
          }
        >
          {toClose.length === 0 ? (
            <Text style={muted}>{filtered ? "찾는 것이 없습니다." : "닫을 세션이 없습니다."}</Text>
          ) : (
            <RowTable theme={theme} wide={wide} text="한 일">
              {toClose.map((item) => (
                <CloseRow
                  key={item.row.key}
                  {...common(item)}
                  git={notes.git[item.row.agentId]}
                  inUse={inUse(item.row)}
                  wide={wide}
                  chosen={chosen.has(choiceOf(item))}
                  choose={notes.closer ? (on) => choose([choiceOf(item)], on) : undefined}
                />
              ))}
            </RowTable>
          )}
        </Section>

        {cleaning.length > 0 ? (
          <Section theme={theme} mark={<StatusRing color={stateColor(theme, "running")} filled motion="spin" />} title="정리 중" count={cleaning.length} {...fold("cleaning")} color={stateColor(theme, "running")}>
            <RowTable theme={theme} wide={wide} text="한 일">
              {cleaning.map((item) => (
                <CloseRow key={item.row.key} {...common(item)} git={notes.git[item.row.agentId]} inUse={inUse(item.row)} wide={wide} chosen={false} />
              ))}
            </RowTable>
          </Section>
        ) : null}

        {unwritten.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: fold("unwritten").expanded }} onPress={fold("unwritten").onToggle} style={row}>
              <Icon name={fold("unwritten").expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
              <Text style={muted}>{`요약 전  ${unwritten.length}`}</Text>
            </Pressable>
            {fold("unwritten").expanded ? unwritten.map((item) => <SessionLine key={item.row.key} {...common(item)} showProject />) : null}
          </View>
        ) : null}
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
      {replying ? <ReplyDialog theme={theme} items={replying} onSent={(keys) => { choose(keys, false); setSent((all) => new Set([...all, ...keys])); }} onClose={() => setReplying(null)} /> : null}
      {closing && notes.closer ? (
        <CloseDialog theme={theme} items={closing} git={notes.git} inUse={inUse} closer={notes.closer} onSent={startCleanup} onClose={() => setClosing(null)} />
      ) : null}
    </View>
  );
}

/** `mark` is the step's number, or an icon for a part that is not a step. */
function Section(props: { theme: PluginTheme; mark: ReactNode; title: string; count: number; color: string; expanded: boolean; onToggle: () => void; trailing?: ReactNode; children: ReactNode }) {
  const { theme, mark, title, count, color, expanded, onToggle, trailing, children } = props;
  return (
    <View style={{ gap: 10 }}>
      <View style={[row, { gap: 10 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${count}`} accessibilityState={{ expanded }} hitSlop={6} onPress={onToggle} style={[row, { gap: 10 }]}>
          <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={16} color={theme.colors.foregroundMuted} />
          <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: withAlpha(color, 0.16) }}>
            {typeof mark === "number" ? <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: "700", color }}>{mark}</Text> : mark}
          </View>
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

function RowTable({ theme, wide, text, children }: { theme: PluginTheme; wide: boolean; text: string; children: ReactNode }) {
  const { colors } = theme;
  const cell = (style: { flex: number } | { width: number }, text: string) => <Text style={{ ...style, color: colors.foregroundMuted, fontSize: 11 }}>{text}</Text>;
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: "hidden" }}>
      {wide ? (
        <View style={{ flexDirection: "row", gap: 14, paddingHorizontal: 14, paddingVertical: 7 }}>
          <View style={{ width: CHECK_WIDTH }} />
          {cell({ flex: COLUMNS.session }, "세션")}
          {cell({ flex: COLUMNS.todo }, text)}
          {cell({ width: COLUMNS.commit }, "커밋")}
          {cell({ width: COLUMNS.push }, "push·MR")}
          {cell({ width: COLUMNS.folder }, "worktree")}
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
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
    >
      <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={14} color={colors.foregroundMuted} />
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} /> : null}
      <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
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
  now: number;
  onOpen?: () => void;
}

/** A choice belongs to the note it was made for. */
const choiceOf = ({ row, note }: TodoItem) => `${row.key}@${note?.readAt ?? ""}`;
/** The suggested answer while its note still holds. */
const replyOf = ({ note, outdated }: TodoItem) => (note && !outdated ? note.reply : "");

function toneColor({ colors }: PluginTheme, tone: Tone): string {
  return { good: colors.statusSuccess, warn: colors.statusWarning, bad: colors.statusDanger, neutral: colors.foregroundMuted }[tone];
}

export function NoteText({ theme, text, muted, lines }: { theme: PluginTheme; text: string; muted?: boolean; lines?: number }) {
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

/** A badge's meaning as an icon alone, for a line too full for words. */
function Mark({ icon, label, color }: { icon: string; label: string; color: string }) {
  return <View accessible accessibilityRole="image" accessibilityLabel={label}><Icon name={icon} size={12} color={color} /></View>;
}

/** The grid's mark for a session whose runtime has stopped. */
function ClosedBadge({ theme }: { theme: PluginTheme }) {
  return <View style={{ flexShrink: 0, paddingTop: 2 }}><Badge text={STATUS_LABEL.closed} color={stateColor(theme, "archived")} /></View>;
}

/** When the session last replied. An icon says so, as for the cache time beside it. */
function ReplyTime({ theme, time }: { theme: PluginTheme; time: string }) {
  const color = theme.colors.foregroundMuted;
  return (
    <View accessible accessibilityLabel={`마지막 응답 ${time}`} style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
      <Icon name="ArrowDownLeft" size={12} color={color} />
      <Text style={{ color, fontSize: 11, fontVariant: ["tabular-nums"] }}>{time}</Text>
    </View>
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
function SessionLine({ theme, item, cache, host, pinned, now, onOpen, showProject, markClosed = true }: ItemProps & { showProject: boolean; markClosed?: boolean }) {
  const { colors } = theme;
  const { row: session, outdated } = item;
  const state = STATE_TEXT[session.state];
  const title = titleBeside(item);
  const repliedAt = useLastReply(session);
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={`${nameOf(item)} 열기`} disabled={!onOpen} onPress={onOpen} style={{ flexShrink: 1 }}>
          {({ hovered }: { pressed: boolean; hovered?: boolean }) => (
            <Text style={{ color: hovered ? colors.accent : colors.foreground, fontSize: 13, lineHeight: 20, fontWeight: "400" }} numberOfLines={2}>{nameOf(item)}</Text>
          )}
        </Pressable>
        {markClosed && session.closed ? <ClosedBadge theme={theme} /> : null}
      </View>
      {title ? <Text numberOfLines={1} style={{ color: colors.foregroundMuted, fontSize: 11 }}>{title}</Text> : null}
      <View style={row}>
        {pinned ? <Icon name="Pin" size={11} color={colors.accent} /> : null}
        {showProject ? <Text style={{ color: projectColor(session.project), fontSize: 11 }}>{session.project}</Text> : null}
        {isImportant(item) ? <Mark icon="Flag" label="중요" color={colors.statusDanger} /> : null}
        {session.state === "finished" ? <Mark icon="Mail" label="안 읽음" color={stateColor(theme, session.state)} /> : state ? <Badge text={state} color={stateColor(theme, session.state)} /> : null}
        {outdated && session.state !== "running" ? <Mark icon="FileClock" label="요약이 오래됨" color={colors.statusWarning} /> : null}
        {host ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{host}</Text> : null}
        {repliedAt ? <ReplyTime theme={theme} time={shortTime(repliedAt, now)} /> : null}
        {cache ? <CacheLabel theme={theme} cache={cache} /> : null}
      </View>
    </View>
  );
}

interface ThreadProps {
  theme: PluginTheme;
  thread: Thread;
  git: Notes["git"];
  propsOf: (item: TodoItem) => ItemProps;
  isChosen: (item: TodoItem) => boolean;
  choose: (item: TodoItem, on: boolean) => void;
  isSent: (item: TodoItem) => boolean;
  onSent: (item: TodoItem) => void;
}

/** The change request's own state, shown once for the thread. */
function requestBadge({ mr, members }: Thread, git: Notes["git"]): GitBadge | null {
  const states = mr ? members.map(({ item }) => git[item.row.agentId]).filter((state) => state?.isGit && state.pr && isSameRequest(state.pr.url, mr.url)) : [];
  // From a folder that has everything the request has, when there is one.
  const state = states.find((state) => state?.isGit && state.unpushed === 0) ?? states[0];
  return state ? gitBadges(state, false).push : null;
}

/** A session's own push state, unless the thread's head already says it. */
function memberPush(git: GitState | undefined, mr: Thread["mr"], head: GitBadge | null): GitBadge | null {
  const { push } = gitBadges(git, false);
  return mr && push?.url && isSameRequest(push.url, mr.url) && push.text === head?.text ? null : push;
}

function ThreadHead({ theme, thread, badge }: { theme: PluginTheme; thread: Thread; badge: GitBadge | null }) {
  const { colors } = theme;
  const { mr, members } = thread;
  const project = members[0]!.item.row.project;
  return (
    <View style={{ gap: 4 }}>
      {mr ? (
        <Pressable accessibilityRole="link" accessibilityLabel={`${mr.label}, 브라우저에서 열기`} onPress={() => void Linking.openURL(mr.url)}>
          <Text numberOfLines={2} style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>
            <Text style={{ color: colors.accent, fontWeight: "600" }}>{mr.label}</Text>
            {mr.title ? `  ${mr.title}` : ""}
          </Text>
        </Pressable>
      ) : null}
      <View style={[row, { gap: 10 }]}>
        <Text style={{ color: projectColor(project), fontSize: 11 }}>{project}</Text>
        {badge ? <Text style={{ color: toneColor(theme, badge.tone), fontSize: 11 }}>{badge.text.replace(`${mr!.label} `, "")}</Text> : null}
        {members.length > 1 ? <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{`세션 ${members.length}개`}</Text> : null}
      </View>
    </View>
  );
}

function Unlocks({ theme, unlocks, propsOf }: { theme: PluginTheme; unlocks: Thread["unlocks"]; propsOf: ThreadProps["propsOf"] }) {
  const { colors } = theme;
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>이 일이 끝나면 할 수 있는 것</Text>
      {unlocks.map(({ label, item }) => (
        <Pressable key={`${item.row.key}:${label}`} accessibilityRole="link" accessibilityLabel={`${nameOf(item)} 열기`} onPress={propsOf(item).onOpen} style={{ flexDirection: "row", gap: 6 }}>
          <View style={{ paddingTop: 3 }}><Icon name="CornerDownRight" size={12} color={colors.statusWarning} /></View>
          <Text style={{ flexShrink: 1, color: colors.foreground, fontSize: 12, lineHeight: 18 }}>
            {label}
            <Text style={{ color: colors.foregroundMuted }}>{`  ${nameOf(item)}`}</Text>
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** One piece of work: its change request, and the sessions on it in the order they can go on. */
function ThreadCard(props: ThreadProps) {
  const { theme, thread, git, propsOf } = props;
  const { colors } = theme;
  const { mr, members, unlocks } = thread;
  const badge = requestBadge(thread, git);
  return (
    <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface1, padding: 14, gap: 12 }}>
      {mr || members.length > 1 ? <ThreadHead theme={theme} thread={thread} badge={badge} /> : null}
      <View>
        {members.map((member, index) => <ThreadRow key={member.item.row.key} {...memberProps(props, member, index, badge)} />)}
      </View>
      {unlocks.length > 0 ? <View style={{ paddingTop: 10, borderTopWidth: 1, borderColor: colors.border }}><Unlocks theme={theme} unlocks={unlocks} propsOf={propsOf} /></View> : null}
    </View>
  );
}

/** The same thread as rows of a table: its head, then its sessions on one rail. */
function ThreadLines({ wide, ...props }: ThreadProps & { wide: boolean }) {
  const { theme, thread, git, propsOf } = props;
  const { colors } = theme;
  const { mr, members, unlocks } = thread;
  const badge = requestBadge(thread, git);
  const joined = mr !== null || members.length > 1;
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border }}>
      {joined ? <View style={{ paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.surface1 }}><ThreadHead theme={theme} thread={thread} badge={badge} /></View> : null}
      <View style={{ paddingHorizontal: 14, paddingVertical: 11 }}>
        {members.map((member, index) => <ThreadRow key={member.item.row.key} {...memberProps(props, member, index, badge)} columns={wide} list />)}
      </View>
      {unlocks.length > 0 ? <View style={{ paddingLeft: wide ? 14 + CHECK_WIDTH + 14 : 14, paddingRight: 14, paddingBottom: 11 }}><Unlocks theme={theme} unlocks={unlocks} propsOf={propsOf} /></View> : null}
    </View>
  );
}

function memberProps({ thread: { mr, members }, git, propsOf, isChosen, choose, isSent, onSent }: ThreadProps, member: Member, index: number, head: GitBadge | null): ThreadRowProps {
  const { item } = member;
  const project = members[0]!.item.row.project;
  return {
    ...propsOf(item),
    member,
    git: git[item.row.agentId],
    push: memberPush(git[item.row.agentId], mr, head),
    showProject: (!mr && members.length === 1) || item.row.project !== project,
    rail: members.length > 1 ? (index === members.length - 1 ? "last" : "middle") : null,
    chosen: isChosen(item),
    choose: (on) => choose(item, on),
    sent: isSent(item),
    onSent: () => onSent(item),
  };
}

const QUIET_ROLE: Partial<Record<Member["role"], string>> = { running: "지금 작업 중", same: "같은 일, 다른 세션에서 처리", done: "끝남, 닫아도 됨" };

interface ThreadRowProps extends ItemProps {
  member: Member;
  git: GitState | undefined;
  push: GitBadge | null;
  showProject: boolean;
  rail: "middle" | "last" | null;
  chosen: boolean;
  choose: (on: boolean) => void;
  sent: boolean;
  onSent: () => void;
}

/**
 * A session in its thread. What to do stands out; one whose work is done elsewhere takes a line until it
 * is opened. `columns` lays the same parts out as a table row, and `list` keeps the answer to a line.
 */
function ThreadRow({ member, git, push, rail, chosen, choose, sent, onSent, columns, list, ...props }: ThreadRowProps & { columns?: boolean; list?: boolean }) {
  const { theme, item } = props;
  const { colors } = theme;
  const { row: session, note, outdated } = item;
  const [full, setFull] = useState(false);
  const fresh = note && !outdated ? note : null;
  const quiet = QUIET_ROLE[member.role];
  const reply = member.role === "own" ? replyOf(item) : "";
  const detail = fresh ? fresh.todo || fresh.state : (note?.state ?? "");
  const badges = gitBadges(git, false);
  const tone = member.role === "own" ? colors.accent : member.role === "running" ? stateColor(theme, "running") : colors.foregroundMuted;
  const toggle = () => setFull(!full);
  const check = reply && !sent ? <CheckBox theme={theme} label={`${nameOf(item)} 선택`} on={chosen} onChange={choose} /> : null;
  const work = (
    <View style={{ gap: 4, minWidth: 0 }}>
      {quiet ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${quiet}, ${full ? "줄이기" : "전체 보기"}`} accessibilityState={{ expanded: full }} hitSlop={6} onPress={toggle} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text style={{ color: tone, fontSize: 11 }}>{quiet}</Text>
          {detail ? <Icon name={full ? "ChevronUp" : "ChevronDown"} size={12} color={tone} /> : null}
        </Pressable>
      ) : (
        <>
          {member.role === "next" ? <Text style={{ color: colors.statusWarning, fontSize: 11 }}>{`이어서 · ${member.after.find(({ blocks }) => blocks)?.label ?? "앞 일이 끝난 뒤"}`}</Text> : null}
          <Text selectable style={{ color: member.role === "next" ? colors.foregroundMuted : colors.foreground, fontSize: list ? 14 : 15, lineHeight: 21, fontWeight: "600" }}>{actionOf(item)}</Text>
        </>
      )}
      {!columns ? <SessionLine {...props} markClosed={false} /> : null}
      {detail && (!quiet || full) ? (
        <Pressable accessibilityRole="button" accessibilityLabel={full ? "줄이기" : "전체 보기"} accessibilityState={{ expanded: full }} onPress={toggle}>
          <NoteText theme={theme} text={detail} muted lines={full ? undefined : list ? 1 : 2} />
        </Pressable>
      ) : null}
      {full && fresh?.todo && fresh.state ? <NoteText theme={theme} text={`지금 상태: ${fresh.state}`} muted /> : null}
      {member.after.filter(({ blocks }) => !blocks).map(({ label }) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="CornerDownRight" size={12} color={colors.foregroundMuted} />
          <Text style={{ flexShrink: 1, color: colors.foregroundMuted, fontSize: 12 }}>{`그다음: ${label}`}</Text>
        </View>
      ))}
      {!columns && !quiet ? (
        <View style={[row, { gap: 12 }]}>
          <GitCell theme={theme} badge={badges.commit} />
          <GitCell theme={theme} badge={push} />
          <GitCell theme={theme} badge={badges.folder} />
        </View>
      ) : null}
      {!reply ? null : sent ? (
        <Text style={{ color: colors.statusSuccess, fontSize: 12 }}>답을 보냈습니다.</Text>
      ) : list && !full ? (
        // The whole answer shows before a button can send it.
        <Pressable accessibilityRole="button" accessibilityLabel={`답 보기: ${reply}`} onPress={toggle} style={{ flexDirection: "row", gap: 6 }}>
          <View style={{ paddingTop: 3 }}><Icon name="MessageCircleReply" size={12} color={colors.accent} /></View>
          <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.accent, fontSize: 12, lineHeight: 18 }}>{reply}</Text>
        </Pressable>
      ) : (
        <Answer theme={theme} item={item} text={reply} onOpen={props.onOpen} onSent={onSent} />
      )}
    </View>
  );
  const space = rail === "middle" ? (list ? 12 : 16) : 0;
  const line = rail ? (
    <View style={{ width: 12, alignItems: "center", ...(columns ? { flex: 1 } : null) }}>
      <View style={{ marginTop: 6, width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: tone, backgroundColor: member.role === "own" ? tone : "transparent" }} />
      {rail === "middle" ? <View style={{ flex: 1, width: 1, marginTop: 4, marginBottom: -2, backgroundColor: colors.border }} /> : null}
    </View>
  ) : null;
  if (columns) {
    return (
      <View style={{ flexDirection: "row", gap: 14 }}>
        <View style={{ width: CHECK_WIDTH, alignItems: "center" }}>{line ?? check}</View>
        <View style={{ flex: COLUMNS.session, minWidth: 0, paddingBottom: space, flexDirection: "row", gap: 8 }}>
          {line ? check : null}
          <View style={{ flex: 1, minWidth: 0 }}><SessionLine {...props} /></View>
        </View>
        <View style={{ flex: COLUMNS.todo, minWidth: 0, paddingBottom: space }}>{work}</View>
        <View style={{ width: COLUMNS.commit }}><GitCell theme={theme} badge={badges.commit} /></View>
        <View style={{ width: COLUMNS.push }}><GitCell theme={theme} badge={push} /></View>
        <View style={{ width: COLUMNS.folder }}><GitCell theme={theme} badge={badges.folder} /></View>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {line}
      <View style={{ flex: 1, minWidth: 0, paddingBottom: space }}>{work}</View>
      {session.closed ? <ClosedBadge theme={theme} /> : null}
      {check}
    </View>
  );
}

/** The suggested answer, whole, as either button uses it as it stands. */
function Answer({ theme, item, text, onOpen, onSent }: { theme: PluginTheme; item: TodoItem; text: string; onOpen?: () => void; onSent: () => void }) {
  const { colors } = theme;
  const { hostId, agentId } = item.row;
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const send = () => run(async () => {
    await sendTo(hostId, agentId, text);
    onSent();
    toast.show(`답을 보냈습니다: ${nameOf(item)}`);
  });
  const fill = () => run(async () => {
    if (await fillComposer(hostId, agentId, text)) return;
    await copyText(text);
    onOpen?.();
    toast.show("입력창에 바로 넣을 수 없어 답을 복사했습니다. 붙여 넣어 주십시오.");
  });
  return (
    <View style={{ gap: 8, marginTop: 3, padding: 10, borderRadius: 8, backgroundColor: withAlpha(colors.accent, 0.08) }}>
      <Text selectable style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>{text}</Text>
      <View style={row}>
        <SmallButton theme={theme} icon="Send" label="바로 보내기" primary disabled={busy} onPress={() => void send()} />
        <SmallButton theme={theme} icon="PenLine" label="입력창에 넣고 열기" disabled={busy} onPress={() => void fill()} />
      </View>
    </View>
  );
}

function SmallButton(props: { theme: PluginTheme; icon: string; label: string; primary?: boolean; disabled: boolean; onPress: () => void }) {
  const { theme, icon, label, primary, disabled, onPress } = props;
  const { colors } = theme;
  const color = primary ? colors.accentForeground : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, borderWidth: 1, borderColor: primary ? colors.accent : colors.border, backgroundColor: primary ? colors.accent : colors.surface0, opacity: disabled ? 0.5 : 1 }}
    >
      <Icon name={icon} size={12} color={color} />
      <Text style={{ color, fontSize: 12, fontWeight: primary ? "600" : "400" }}>{label}</Text>
    </Pressable>
  );
}

function CheckBox({ theme, label, on, onChange }: { theme: PluginTheme; label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Pressable accessibilityRole="checkbox" aria-checked={on} accessibilityLabel={label} hitSlop={10} onPress={() => onChange(!on)} style={{ paddingTop: 2 }}>
      <Icon name={on ? "SquareCheckBig" : "Square"} size={16} color={on ? theme.colors.accent : theme.colors.foregroundMuted} />
    </Pressable>
  );
}

/** A finished session: what it did and whether its folder can go. */
function CloseRow({ git, inUse, wide, chosen, choose, ...props }: ItemProps & {
  git: GitState | undefined;
  /** Another unfinished session works in the same folder. */
  inUse: boolean;
  wide: boolean;
  chosen: boolean;
  /** Missing without a session that tidies up, or while it tidies up this one. */
  choose?: (on: boolean) => void;
}) {
  const { theme, item } = props;
  const { colors } = theme;
  const badges = gitBadges(git, true, inUse);
  const cells = [[COLUMNS.commit, badges.commit], [COLUMNS.push, badges.push], [COLUMNS.folder, badges.folder]] as const;
  const check = <View style={{ width: CHECK_WIDTH }}>{choose ? <CheckBox theme={theme} label={`${nameOf(item)} 선택`} on={chosen} onChange={choose} /> : null}</View>;
  const text = <NoteText theme={theme} text={item.note?.state ?? ""} muted />;
  const frame = { flexDirection: "row", gap: wide ? 14 : 10, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderColor: colors.border, backgroundColor: chosen ? withAlpha(colors.accent, 0.07) : undefined } as const;
  if (!wide) {
    return (
      <View style={frame}>
        {check}
        <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
          <SessionLine {...props} showProject />
          {text}
          <View style={[row, { gap: 12 }]}>{cells.map(([size, badge]) => (badge ? <GitCell key={size} theme={theme} badge={badge} /> : null))}</View>
        </View>
      </View>
    );
  }
  return (
    <View style={frame}>
      {check}
      <View style={{ flex: COLUMNS.session, minWidth: 0 }}><SessionLine {...props} showProject /></View>
      <View style={{ flex: COLUMNS.todo, minWidth: 0 }}>{text}</View>
      {cells.map(([size, badge]) => <View key={size} style={{ width: size }}><GitCell theme={theme} badge={badge} /></View>)}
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
  onSent: (items: readonly TodoItem[], closer: NonNullable<Notes["closer"]>) => void;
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
      // From the render of the press, so it knows the last prompt from before the request.
      onSent(items, closer);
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
