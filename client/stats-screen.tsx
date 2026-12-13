import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc, useSettings, type PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { STATS_PREFERENCES, STATS_RANGES, statsRpc, type StatsSummary } from "../shared/stats";
import { Chip } from "./chip";
import { projectColor, providerColor, withAlpha } from "./palette";

type Range = (typeof STATS_RANGES)[number];
type Day = StatsSummary["days"][number];
const RANGE_LABEL: Record<Range, string> = { 1: "Today", 7: "7 days", 30: "30 days" };
const TOP = 10;
const LEGEND_PROJECTS = 8;
/** Projects named in the day callout; the rest fold into "+N", so the callout never grows. */
const CALLOUT_PROJECTS = 4;
/** While first-time indexing runs, refresh so the numbers fill in. */
const INDEXING_POLL_MS = 3000;

/** Plain-language meanings, shown in the guide and when a metric is hovered or pressed. */
const GLOSSARY = [
  { term: "Session", text: "Paseo 채팅 하나입니다. 선택한 기간에 프롬프트를 받았거나 턴을 마쳤으면 셉니다." },
  { term: "Prompt", text: "세션에 보낸 메시지입니다. Paseo 폼이나 카드로 보낸 답도 포함됩니다." },
  { term: "Turn", text: "프롬프트부터 에이전트 답변이 끝날 때까지의 한 번입니다. 통계 기록을 시작한 뒤부터 셉니다." },
  { term: "Tokens", text: "모델이 처리한 글의 양입니다. input은 새로 읽은 글, cache는 저렴하게 다시 읽은 이전 맥락, output은 모델이 쓴 글입니다." },
  { term: "API-equivalent cost", text: "API 요금으로 쳤을 때의 비용으로, provider가 알려준 값입니다. 구독 요금과는 다릅니다. Codex와 Cursor는 알려주지 않습니다." },
  { term: "Approval wait", text: "에이전트가 권한을 요청한 뒤 답할 때까지 걸린 시간입니다. 길수록 에이전트가 나를 기다린 시간이 깁니다." },
  { term: "Cache hit", text: "입력 중 프롬프트 캐시에서 다시 읽은 비율입니다. 높을수록 저렴하고 빠릅니다." },
  { term: "Skill", text: "에이전트가 불러 쓴 지침 묶음입니다. 리뷰 체크리스트나 작업 절차 같은 것입니다." },
  { term: "MCP server", text: "에이전트가 호출한 외부 도구 제공자입니다(Playwright, Context7 등). 누르면 도구별로 펼쳐집니다." },
  { term: "Paseo bookkeeping", text: "에이전트가 Paseo 사이드바와 진행 패널에 스스로 보내는 기록 호출입니다. 직접 고른 도구가 묻히지 않도록 기본으로 숨깁니다." },
  { term: "Tool failure rate", text: "도구 호출 중 실패하거나 취소된 비율입니다. 거절한 승인 요청도 취소로 셉니다. 5회 이상 호출된 도구만 보여줍니다." },
] as const;
const help = (term: (typeof GLOSSARY)[number]["term"]) => GLOSSARY.find((g) => g.term === term)?.text ?? "";

function compact(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}초`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}분` : `${(m / 60).toFixed(1)}시간`;
}

/** A yyyy-mm-dd local date in the system's locale, with its weekday. */
function longDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function usePrefs() {
  const settings = useSettings(STATS_PREFERENCES);
  const [prefs, setPrefs] = useState<{ days: Range; showPaseoInternal: boolean }>({ days: 7, showPaseoInternal: false });
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current || settings.status !== "ready") return;
    loaded.current = true;
    setPrefs(settings.values);
  }, [settings]);
  const update = (patch: Partial<typeof prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (settings.status === "ready") void settings.save(next, settings.revision);
  };
  return [prefs, update] as const;
}

export function StatsScreen(props: PluginScreenProps) {
  const { theme, navigation, host } = props;
  // Newer apps pass openScreen to screens; 0.19.1's types do not, so hide Show Grid without it.
  const openScreen = (props as { openScreen?: (input: { screenId: string }) => void }).openScreen;
  const { colors } = theme;
  const [prefs, setPrefs] = usePrefs();
  const fetchStats = useRpc(statsRpc);
  const [data, setData] = useState<StatsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [metricHelp, setMetricHelp] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const load = useCallback(() => {
    fetchStats({ days: prefs.days, utcOffsetMinutes: -new Date().getTimezoneOffset() })
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : String(caught)));
  }, [fetchStats, prefs.days]);

  useEffect(() => {
    setSelectedDay(null);
    load();
  }, [load]);

  useEffect(() => {
    if (!data?.indexing) return;
    const timer = setTimeout(load, INDEXING_POLL_MS);
    return () => clearTimeout(timer);
  }, [data, load]);

  const agents = useMemo(() => new Map((data?.agents ?? []).map((a) => [a.agentId, a])), [data]);
  const projectNames = useMemo(() => new Map((data?.agents ?? []).map((a) => [a.projectKey, a.projectName])), [data]);
  const nameOf = (key: string) => projectNames.get(key) ?? key.split("/").pop() ?? key;

  const mcpRows = useMemo(
    () =>
      (data?.mcp ?? [])
        .map((row) => {
          const tools = row.tools.filter((t) => prefs.showPaseoInternal || !t.internal);
          return { server: row.server, tools, count: tools.reduce((sum, t) => sum + t.count, 0) };
        })
        .filter((row) => row.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, TOP),
    [data, prefs.showPaseoInternal],
  );

  const text = (size: number, muted = false) => ({ color: muted ? colors.foregroundMuted : colors.foreground, fontSize: size });

  const header = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      {STATS_RANGES.map((days) => (
        <Chip key={days} theme={theme} label={RANGE_LABEL[days]} selected={prefs.days === days} onPress={() => setPrefs({ days })} />
      ))}
      <Text style={[text(12, true), { marginLeft: 4 }]}>{host.label}</Text>
      <View style={{ marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Chip theme={theme} label="Refresh" leading={<Icon name="RefreshCw" size={13} color={colors.accent} />} selected={false} onPress={load} />
        <Chip
          theme={theme}
          label={guideOpen ? "Hide guide" : "How to read"}
          leading={<Icon name="BookOpen" size={13} color={guideOpen ? colors.accentForeground : colors.accent} />}
          selected={guideOpen}
          onPress={() => setGuideOpen(!guideOpen)}
        />
        {typeof openScreen === "function" ? (
          <>
            <View style={{ width: 1, alignSelf: "stretch", marginVertical: 4, backgroundColor: colors.border }} />
            <Chip
              theme={theme}
              label="Show Grid"
              leading={<Icon name="LayoutGrid" size={13} color={colors.accent} />}
              selected={false}
              onPress={() => openScreen({ screenId: "grid" })}
            />
          </>
        ) : null}
      </View>
    </View>
  );

  if (!data) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
        {header}
        <Text style={text(13, true)}>{error ? `통계를 불러오지 못했습니다: ${error}. Refresh를 눌러 다시 시도하세요.` : "통계를 불러오는 중…"}</Text>
      </ScrollView>
    );
  }

  const { totals } = data;
  const tokens = totals.inputTokens + totals.cachedInputTokens + totals.outputTokens;
  const cacheBase = totals.inputTokens + totals.cachedInputTokens;
  const recordedFrom = data.recordingSince ? new Date(data.recordingSince).toLocaleDateString() : null;
  const maxDay = Math.max(1, ...data.days.map((d) => d.prompts));
  const busiest = data.days.reduce<Day | null>((best, d) => (d.prompts > (best?.prompts ?? 0) ? d : best), null);
  const focusDay = data.days.find((d) => d.date === (hoveredDay ?? selectedDay)) ?? null;
  const listDay = data.days.find((d) => d.date === selectedDay) ?? null;
  const modelTotal = data.models.reduce((sum, m) => sum + m.prompts, 0) || 1;
  const anyTokens = data.projects.some((row) => row.tokens > 0);
  const axisWidth = 6 + String(maxDay).length * 6;

  // The busiest projects of the range, for the chart legend.
  const legend = new Map<string, number>();
  for (const d of data.days) for (const p of d.projects) legend.set(p.key, (legend.get(p.key) ?? 0) + p.prompts);
  const legendRows = [...legend].sort((a, b) => b[1] - a[1]).slice(0, LEGEND_PROJECTS);

  const sourceNote =
    `${recordedFrom ? `토큰·비용·승인 대기는 ${recordedFrom}부터 기록합니다. ` : ""}세션·스킬·도구는 저장된 채팅에서 읽습니다.` +
    (data.indexing ? ` 채팅 ${data.indexing}개를 처음 읽는 중…` : "");

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
      {header}
      {error ? <Text style={{ color: colors.statusDanger, fontSize: 12 }}>새로고침 실패: {error}. 아래 수치는 마지막으로 불러온 값입니다.</Text> : null}

      {guideOpen ? (
        <View style={{ gap: 10, padding: 14, borderRadius: 10, backgroundColor: withAlpha(colors.accent, 0.08), borderWidth: 1, borderColor: withAlpha(colors.accent, 0.35) }}>
          <Text style={[text(14), { fontWeight: "600" }]}>통계 읽는 법</Text>
          <Text style={[text(12, true), { lineHeight: 18 }]}>
            이 화면은 플러그인이 설치된 호스트({host.label})만 보여줍니다. 활동·스킬·도구는 저장된 모든 채팅에서 읽기 때문에 Paseo가 기록을 남긴 시점까지 거슬러 올라갑니다.
            토큰·비용·승인 대기는 턴이 끝날 때마다 기록되므로{recordedFrom ? ` ${recordedFrom}부터` : ""} 쌓이기 시작합니다. 숫자, 막대, 날짜에 마우스를 올리거나 누르면 뜻과
            정확한 값이 각 영역의 안내 줄에 나옵니다.
          </Text>
          <View style={{ gap: 8 }}>
            {GLOSSARY.map((g) => (
              <View key={g.term} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Text style={[text(12), { fontWeight: "600", width: 140 }]}>{g.term}</Text>
                <Text style={[text(12, true), { flex: 1, minWidth: 200, lineHeight: 17 }]}>{g.text}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Metric theme={theme} label="Sessions" value={String(totals.sessions)} note={`프롬프트 ${totals.prompts}개`} help={help("Session")} onExplain={setMetricHelp} />
          <Metric
            theme={theme}
            label="Tokens"
            value={compact(tokens)}
            note={`input ${compact(totals.inputTokens)}, cache ${compact(totals.cachedInputTokens)}, output ${compact(totals.outputTokens)}`}
            help={help("Tokens")}
            onExplain={setMetricHelp}
          />
          <Metric
            theme={theme}
            label="API-equivalent cost"
            value={totals.costTurns ? `$${totals.costUsd.toFixed(2)}` : "—"}
            note={totals.turns ? `턴 ${totals.turns}개 중 ${totals.costTurns}개가 비용 보고` : "아직 기록된 턴 없음"}
            help={help("API-equivalent cost")}
            onExplain={setMetricHelp}
          />
          <Metric
            theme={theme}
            label="Approval wait"
            value={totals.approvals ? duration(totals.approvalWaitMs) : "—"}
            note={totals.approvals ? `승인 ${totals.approvals}회, 평균 ${duration(totals.approvalWaitMs / totals.approvals)}` : "아직 기록된 승인 없음"}
            help={help("Approval wait")}
            onExplain={setMetricHelp}
          />
          <Metric
            theme={theme}
            label="Cache hit"
            value={cacheBase ? `${Math.round((totals.cachedInputTokens / cacheBase) * 100)}%` : "—"}
            note="전체 입력 중 캐시 비율"
            help={help("Cache hit")}
            onExplain={setMetricHelp}
          />
        </View>
        <Caption theme={theme} lines={2} active={metricHelp !== null}>
          {metricHelp ?? sourceNote}
        </Caption>
      </View>

      <Section theme={theme} title="Activity by day" note="막대 하나가 하루의 프롬프트 수이고, 색은 프로젝트입니다. 마우스를 올리면 내역이, 누르면 그날 세션 목록이 나옵니다.">
        <View style={{ height: 56, padding: 10, borderRadius: 8, backgroundColor: colors.surface1, gap: 6, overflow: "hidden" }} accessibilityLiveRegion="polite">
          {focusDay ? (
            <>
              <Text style={text(13)} numberOfLines={1}>
                <Text style={{ fontWeight: "600" }}>{longDate(focusDay.date)}</Text>
                {focusDay.prompts
                  ? `  세션 ${focusDay.sessions.length}개에서 프롬프트 ${focusDay.prompts}개`
                  : focusDay.sessions.length
                    ? `  저장된 프롬프트 없이 세션 ${focusDay.sessions.length}개`
                    : "  활동 없음"}
              </Text>
              <View style={{ flexDirection: "row", columnGap: 12, overflow: "hidden" }}>
                {focusDay.projects.slice(0, CALLOUT_PROJECTS).map((p) => (
                  <Swatch key={p.key} theme={theme} color={projectColor(nameOf(p.key))} label={`${nameOf(p.key)} ${p.prompts}`} />
                ))}
                {focusDay.projects.length > CALLOUT_PROJECTS ? (
                  <Text style={text(11, true)}>외 {focusDay.projects.length - CALLOUT_PROJECTS}개</Text>
                ) : null}
              </View>
            </>
          ) : (
            <Text style={text(12, true)} numberOfLines={2}>
              {busiest
                ? `가장 바빴던 날은 ${longDate(busiest.date)}(프롬프트 ${busiest.prompts}개)입니다. 막대에 마우스를 올리면 프로젝트별 내역이 보입니다.`
                : "이 기간에는 아직 프롬프트가 없습니다."}
            </Text>
          )}
        </View>

        <View style={{ flexDirection: "row", gap: 6 }}>
          <View style={{ justifyContent: "space-between", height: 120 }}>
            <Text style={text(10, true)}>{maxDay}</Text>
            <Text style={text(10, true)}>0</Text>
          </View>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 3, height: 120, borderBottomWidth: 1, borderColor: colors.border }}>
            {data.days.map((d) => {
              const focus = hoveredDay ?? selectedDay;
              return (
                <Pressable
                  key={d.date}
                  accessibilityRole="button"
                  accessibilityLabel={`${longDate(d.date)}, 프롬프트 ${d.prompts}개, 세션 ${d.sessions.length}개`}
                  accessibilityState={{ selected: d.date === selectedDay }}
                  onHoverIn={() => setHoveredDay(d.date)}
                  onHoverOut={() => setHoveredDay((current) => (current === d.date ? null : current))}
                  onPress={() => setSelectedDay(d.date === selectedDay ? null : d.date)}
                  style={{ flex: 1, height: "100%", justifyContent: "flex-end", opacity: focus !== null && d.date !== focus ? 0.4 : 1 }}
                >
                  <View
                    style={{
                      height: `${(d.prompts / maxDay) * 100}%`,
                      minHeight: d.prompts ? 3 : 0,
                      flexDirection: "column-reverse",
                      borderTopLeftRadius: 3,
                      borderTopRightRadius: 3,
                      overflow: "hidden",
                    }}
                  >
                    {d.projects.map((p) => (
                      <View key={p.key} style={{ flex: p.prompts, backgroundColor: projectColor(nameOf(p.key)) }} />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
        {data.days.length <= 7 ? (
          <View style={{ flexDirection: "row", gap: 3, marginLeft: axisWidth }}>
            {data.days.map((d) => (
              <Text key={d.date} style={[text(10, true), { flex: 1, textAlign: "center" }]} numberOfLines={1}>
                {data.days.length === 1 ? longDate(d.date) : new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}
              </Text>
            ))}
          </View>
        ) : (
          // Per-bar labels do not fit 30 narrow bars; five evenly spread dates do.
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginLeft: axisWidth }}>
            {[0, 1, 2, 3, 4].map((k) => {
              const d = data.days[Math.round((k * (data.days.length - 1)) / 4)];
              return d ? (
                <Text key={d.date} style={text(10, true)}>
                  {d.date.slice(5).replace("-", "/")}
                </Text>
              ) : null;
            })}
          </View>
        )}

        {legendRows.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 4 }}>
            {legendRows.map(([key, n]) => (
              <Swatch key={key} theme={theme} color={projectColor(nameOf(key))} label={`${nameOf(key)} ${n}`} muted />
            ))}
            {legend.size > LEGEND_PROJECTS ? <Text style={text(11, true)}>외 {legend.size - LEGEND_PROJECTS}개</Text> : null}
          </View>
        ) : null}

        {listDay ? (
          <View style={{ gap: 2, marginTop: 4, paddingTop: 8, borderTopWidth: 1, borderColor: colors.border }}>
            <Text style={text(12, true)}>{longDate(listDay.date)}의 세션입니다. 누르면 해당 세션이 열립니다.</Text>
            {listDay.sessions.map((s) => {
              const agent = agents.get(s.agentId);
              return (
                <Pressable
                  key={s.agentId}
                  accessibilityRole="button"
                  accessibilityHint="이 세션을 엽니다"
                  disabled={!navigation}
                  onPress={() => navigation?.openAgent({ agentId: s.agentId, serverId: host.id })}
                  // RN Web adds `hovered` to the press state; native platforms leave it out.
                  style={(state) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingVertical: 5,
                    paddingHorizontal: 6,
                    borderRadius: 6,
                    backgroundColor: (state as { hovered?: boolean }).hovered ? colors.surface1 : "transparent",
                  })}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: projectColor(agent?.projectName ?? "unknown") }} />
                  <Text style={[text(13), { flex: 1 }]} numberOfLines={1}>
                    {agent?.title || "제목 없는 세션"}
                  </Text>
                  <Text style={[text(12, true), { flexShrink: 1, maxWidth: "45%" }]} numberOfLines={1}>
                    {agent?.projectName ?? ""}, 프롬프트 {s.prompts}개{s.tokens ? `, ${compact(s.tokens)} tokens` : ""}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Section>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <Section theme={theme} title="Top skills" grow>
          <Bars
            theme={theme}
            idle={help("Skill")}
            rows={data.skills.slice(0, TOP).map((s) => ({ key: s.name, label: s.name, value: s.count, hint: `${s.name}: 이 기간에 ${s.count}번 불러왔습니다.` }))}
            empty="이 기간에 불러온 스킬이 없습니다."
          />
        </Section>
        <Section
          theme={theme}
          title="Top MCP servers"
          grow
          trailing={
            <Chip
              theme={theme}
              label="Paseo bookkeeping"
              selected={prefs.showPaseoInternal}
              onPress={() => setPrefs({ showPaseoInternal: !prefs.showPaseoInternal })}
            />
          }
        >
          <McpBars theme={theme} rows={mcpRows} />
        </Section>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <Section theme={theme} title="Tool failure rate" grow>
          <Bars
            theme={theme}
            idle="5회 이상 호출된 도구 중 실패하거나 취소된 비율입니다. 거절한 승인도 취소로 셉니다."
            rows={data.toolFailures.map((t) => ({
              key: t.name,
              label: t.name,
              value: t.failed / t.calls,
              display: `${Math.round((t.failed / t.calls) * 100)}%`,
              hint: `${t.name}: 호출 ${t.calls}회 중 ${t.failed}회가 실패하거나 취소됐습니다.`,
            }))}
            color={colors.statusDanger}
            empty="5회 중 한 번 넘게 실패한 도구가 없습니다."
          />
        </Section>
        <Section theme={theme} title="Models" grow>
          <Bars
            theme={theme}
            idle="세션이 지금 쓰는 모델 기준으로 본 프롬프트 비율입니다."
            rows={data.models.slice(0, TOP).map((m) => ({
              key: `${m.provider}/${m.model}`,
              label: m.model ? `${m.provider} ${m.model}` : m.provider,
              value: m.prompts,
              display: `${Math.round((m.prompts / modelTotal) * 100)}%`,
              hint: `${m.model ?? m.provider}: 프롬프트 ${m.prompts}개가 이 모델의 세션으로 갔습니다.`,
              color: providerColor(theme, m.provider),
            }))}
            empty="이 기간에 프롬프트가 없습니다."
          />
        </Section>
      </View>

      <Section theme={theme} title="Projects">
        <Bars
          theme={theme}
          idle={anyTokens ? "기록된 토큰 순입니다. 마우스를 올리면 세션 수와 비용이 보입니다." : "토큰이 기록되기 전까지는 세션 수 순으로 보여줍니다."}
          rows={data.projects.slice(0, TOP).map((p) => ({
            key: p.key,
            label: p.name,
            value: anyTokens ? p.tokens : p.sessions,
            display: anyTokens ? `${compact(p.tokens)} tokens` : `세션 ${p.sessions}개`,
            hint: `${p.name}: 세션 ${p.sessions}개, 기록된 토큰 ${compact(p.tokens)}${p.costUsd ? `, API 환산 $${p.costUsd.toFixed(2)}` : ""}.`,
            color: projectColor(p.name),
          }))}
          empty="이 기간에 활동이 없습니다."
        />
      </Section>
    </ScrollView>
  );
}

/**
 * A description line with a fixed height. Hover text lands here instead of being inserted next to
 * what was hovered, so nothing below moves and the pointer stays on its target.
 */
function Caption({ theme, lines, active, children }: { theme: PluginTheme; lines: number; active: boolean; children: ReactNode }) {
  const { colors } = theme;
  const lineHeight = 16;
  return (
    <Text
      numberOfLines={lines}
      style={{ height: lines * lineHeight, lineHeight, fontSize: 11, color: active ? colors.foreground : colors.foregroundMuted }}
    >
      {children}
    </Text>
  );
}

function Swatch({ theme, color, label, muted }: { theme: PluginTheme; color: string; label: string; muted?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Text style={{ color: muted ? theme.colors.foregroundMuted : theme.colors.foreground, fontSize: 11 }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** A key number. Hovering it, or pressing it on touch screens, puts its meaning in the caption below the row. */
function Metric(props: { theme: PluginTheme; label: string; value: string; note: string; help: string; onExplain: (text: string | null) => void }) {
  const { theme, label, value, note, help: meaning, onExplain } = props;
  const { colors } = theme;
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. ${note}`}
      accessibilityHint={meaning}
      onHoverIn={() => {
        setHovered(true);
        onExplain(`${label}: ${meaning}`);
      }}
      onHoverOut={() => {
        setHovered(false);
        onExplain(null);
      }}
      onPress={() => onExplain(`${label}: ${meaning}`)}
      style={{
        flexGrow: 1,
        flexBasis: 160,
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: hovered ? withAlpha(colors.accent, 0.6) : colors.border,
        backgroundColor: colors.surface1,
        gap: 2,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>{label}</Text>
        <Icon name="Info" size={11} color={hovered ? colors.accent : colors.foregroundMuted} />
      </View>
      <Text style={{ color: colors.foreground, fontSize: 20, fontWeight: "600" }}>{value}</Text>
      <Text style={{ color: colors.foregroundMuted, fontSize: 11 }} numberOfLines={1}>
        {note}
      </Text>
    </Pressable>
  );
}

function Section(props: { theme: PluginTheme; title: string; note?: string; grow?: boolean; trailing?: ReactNode; children: ReactNode }) {
  const { colors } = props.theme;
  return (
    <View style={[{ gap: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border }, props.grow ? { flexGrow: 1, flexBasis: 300 } : null]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>{props.title}</Text>
        {props.trailing ? <View style={{ marginLeft: "auto" }}>{props.trailing}</View> : null}
      </View>
      {props.note ? <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16 }}>{props.note}</Text> : null}
      {props.children}
    </View>
  );
}

type BarRow = { key: string; label: string; value: number; display?: string; hint?: string; color?: string };

/** Bars with a fixed caption on top: it explains the list, and shows the hovered bar's exact figure. */
function Bars(props: { theme: PluginTheme; rows: BarRow[]; color?: string; empty: string; idle?: string; max?: number }) {
  const { colors } = props.theme;
  const [hovered, setHovered] = useState<string | null>(null);
  const hint = props.rows.find((r) => r.key === hovered)?.hint;
  const max = props.max ?? (Math.max(0, ...props.rows.map((r) => r.value)) || 1);
  return (
    <View style={{ gap: 6 }}>
      {props.idle !== undefined ? (
        <Caption theme={props.theme} lines={2} active={Boolean(hint)}>
          {hint ?? props.idle}
        </Caption>
      ) : null}
      {props.rows.length ? (
        <View style={{ gap: 4 }}>
          {props.rows.map((row) => (
            <BarLine
              key={row.key}
              theme={props.theme}
              row={row}
              max={max}
              color={props.color}
              highlighted={hovered === row.key}
              onHover={(on) => setHovered((current) => (on ? row.key : current === row.key ? null : current))}
            />
          ))}
        </View>
      ) : (
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{props.empty}</Text>
      )}
    </View>
  );
}

/** One bar. Hover only tints it; its text goes to the caption, so the row never changes size. */
function BarLine(props: { theme: PluginTheme; row: BarRow; max: number; color?: string; highlighted?: boolean; onHover?: (on: boolean) => void }) {
  const { theme, row, max, color, highlighted, onHover } = props;
  const { colors } = theme;
  const fill = row.color ?? color ?? colors.accent;
  return (
    <Pressable
      accessible={Boolean(row.hint)}
      accessibilityLabel={`${row.label}, ${row.display ?? compact(row.value)}${row.hint ? `. ${row.hint}` : ""}`}
      onHoverIn={() => onHover?.(true)}
      onHoverOut={() => onHover?.(false)}
      onPress={() => onHover?.(!highlighted)}
      style={{ gap: 3, paddingVertical: 2, paddingHorizontal: 4, marginHorizontal: -4, borderRadius: 6, backgroundColor: highlighted ? colors.surface1 : "transparent" }}
    >
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Text style={{ color: colors.foreground, fontSize: 12, flex: 1 }} numberOfLines={1}>
          {row.label}
        </Text>
        <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>{row.display ?? compact(row.value)}</Text>
      </View>
      <View style={{ height: 5, borderRadius: 3, backgroundColor: withAlpha(colors.foregroundMuted, 0.15) }}>
        <View style={{ width: `${(row.value / max) * 100}%`, height: 5, borderRadius: 3, backgroundColor: fill }} />
      </View>
    </Pressable>
  );
}

function McpBars({ theme, rows }: { theme: PluginTheme; rows: { server: string; count: number; tools: { tool: string; count: number }[] }[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const { colors } = theme;
  const max = rows[0]?.count || 1;
  const hoveredRow = rows.find((r) => r.server === hovered);
  const idle = "에이전트가 호출한 외부 도구 제공자입니다. 누르면 도구별로 펼쳐집니다.";
  const caption = hoveredRow
    ? `${hoveredRow.server}: 호출 ${hoveredRow.count}회, 도구 ${hoveredRow.tools.length}개${hoveredRow.tools[0] ? `. 가장 많이 쓴 도구는 ${hoveredRow.tools[0].tool}(${hoveredRow.tools[0].count}회)입니다.` : ""}`
    : idle;
  return (
    <View style={{ gap: 6 }}>
      <Caption theme={theme} lines={2} active={Boolean(hoveredRow)}>
        {caption}
      </Caption>
      {!rows.length ? <Text style={{ color: colors.foregroundMuted, fontSize: 12 }}>이 기간에 호출된 MCP 도구가 없습니다.</Text> : null}
      <View style={{ gap: 4 }}>
        {rows.map((row) => {
          const expanded = open === row.server;
          return (
            <View key={row.server}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                accessibilityLabel={`${row.server}, 호출 ${row.count}회. 도구 ${expanded ? "접기" : "펼치기"}`}
                onHoverIn={() => setHovered(row.server)}
                onHoverOut={() => setHovered((current) => (current === row.server ? null : current))}
                onPress={() => setOpen(expanded ? null : row.server)}
              >
                <View pointerEvents="none">
                  <BarLine
                    theme={theme}
                    row={{ key: row.server, label: `${expanded ? "▾" : "▸"} ${row.server}`, value: row.count, display: compact(row.count) }}
                    max={max}
                    highlighted={hovered === row.server}
                  />
                </View>
              </Pressable>
              {expanded ? (
                <View style={{ paddingLeft: 14, paddingTop: 2, paddingBottom: 4 }}>
                  <Bars
                    theme={theme}
                    rows={row.tools.slice(0, TOP).map((t) => ({ key: t.tool, label: t.tool, value: t.count }))}
                    color={withAlpha(colors.accent, 0.6)}
                    empty=""
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}
