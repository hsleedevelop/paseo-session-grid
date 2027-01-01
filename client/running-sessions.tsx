import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { CacheLeft } from "./cache-model";
import { projectColor, withAlpha } from "./palette";
import { CacheLabel, stateColor } from "./session-parts";
import { StatusRing } from "./tile";
import type { SessionRow } from "./timeline-model";
import { promptedText } from "./todo-model";
import { useAgentTail, type TailLine } from "./use-agent-tail";

export interface RunningSession {
  session: SessionRow;
  name: string;
  /** The session's own title when `name` is another one. */
  title: string | null;
  cache: CacheLeft | undefined;
  host: string | null;
  pinned: boolean;
  onOpen?: () => void;
}

interface RunningSessionsProps {
  theme: PluginTheme;
  sessions: readonly RunningSession[];
  /** Cards beside each other; 1 stacks them. */
  columns: number;
  /** Rows of one box instead of cards. */
  list: boolean;
  /** Streams what each one is doing while the app is in front. */
  active: boolean;
  now: number;
}

/** The sessions at work, each with what it is doing right now. */
export function RunningSessions({ theme, sessions, columns, list, active, now }: RunningSessionsProps) {
  const { colors } = theme;
  const one = (session: RunningSession, index: number) => (
    <RunningCard key={session.session.key} theme={theme} {...session} active={active} now={now} frame={list ? (index === 0 ? "first" : "row") : "card"} />
  );
  if (list) return <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: "hidden" }}>{sessions.map(one)}</View>;
  // Reads across, so the order stays the same when a card grows.
  const lines = Array.from({ length: Math.ceil(sessions.length / columns) }, (_, line) => sessions.slice(line * columns, (line + 1) * columns));
  return (
    <View style={{ gap: 12 }}>
      {lines.map((line) => (
        <View key={line[0]!.session.key} style={{ flexDirection: "row", gap: 12 }}>
          {Array.from({ length: columns }, (_, index) => (
            <View key={index} style={{ flex: 1, minWidth: 0 }}>{line[index] ? one(line[index], index) : null}</View>
          ))}
        </View>
      ))}
    </View>
  );
}

const ACTIVITY_ICON: Record<TailLine["kind"], string> = { user: "CornerDownRight", assistant: "MessageSquareText", thinking: "Brain", tool: "Terminal", error: "CircleAlert" };

/** The newest line in one line of text: a tool without its progress mark, or the end of what it is writing. */
function activityOf(line: TailLine | undefined): string {
  if (!line) return "작업을 읽는 중";
  if (line.kind === "thinking") return "생각하는 중";
  if (line.kind === "tool") return line.text.replace(/^[✓✗–…] /, "");
  return line.text.trim().split("\n").at(-1)!.trim();
}

function RunningCard(props: RunningSession & { theme: PluginTheme; active: boolean; now: number; frame: "card" | "first" | "row" }) {
  const { theme, session, name, title, cache, host, pinned, onOpen, active, now, frame } = props;
  const { colors } = theme;
  const tone = stateColor(theme, "running");
  const agent = { hostId: session.hostId, id: session.agentId };
  const { lines } = useAgentTail(agent, active, active);
  const line = lines.at(-1);
  const small = { color: colors.foregroundMuted, fontSize: 11 } as const;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${name} 열기`}
      disabled={!onOpen}
      onPress={onOpen}
      style={(state) => {
        const lit = state.pressed || (state as { hovered?: boolean }).hovered;
        const fill = lit ? withAlpha(tone, 0.1) : colors.surface1;
        return frame === "card"
          ? { flexGrow: 1, gap: 10, padding: 14, borderWidth: 1, borderRadius: 12, borderColor: withAlpha(tone, lit ? 0.7 : 0.35), backgroundColor: fill }
          : { gap: 8, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: frame === "first" ? 0 : 1, borderColor: colors.border, backgroundColor: lit ? fill : "transparent" };
      }}
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ paddingTop: 4 }}><StatusRing color={tone} filled motion="spin" /></View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={2} style={{ color: colors.foreground, fontSize: 14, lineHeight: 21, fontWeight: "600" }}>{name}</Text>
          {title ? <Text numberOfLines={1} style={small}>{title}</Text> : null}
        </View>
        {pinned ? <View style={{ paddingTop: 5 }}><Icon name="Pin" size={12} color={colors.accent} /></View> : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 7, backgroundColor: withAlpha(tone, 0.08) }}>
        <Icon name={line ? ACTIVITY_ICON[line.kind] : "Ellipsis"} size={12} color={tone} />
        <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{activityOf(line)}</Text>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: projectColor(session.project) }} />
          <Text style={{ color: projectColor(session.project), fontSize: 11, fontWeight: "600" }}>{session.project}</Text>
        </View>
        <Text style={small}>{promptedText(session.at, now)}</Text>
        {host ? <Text numberOfLines={1} style={{ ...small, flexShrink: 1 }}>{host}</Text> : null}
        {cache ? <CacheLabel theme={theme} cache={cache} /> : null}
      </View>
    </Pressable>
  );
}
