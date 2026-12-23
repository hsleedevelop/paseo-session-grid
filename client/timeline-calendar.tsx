import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import { withAlpha } from "./palette";
import { dayDate, monthWeeks, shiftMonth } from "./timeline-model";

// Any Sunday-first week names the columns.
const WEEKDAYS = ["2026-02-01", "2026-02-02", "2026-02-03", "2026-02-04", "2026-02-05", "2026-02-06", "2026-02-07"];

/** One month with the number of sessions on each day; darker days have more. */
export function TimelineCalendar(props: {
  theme: PluginTheme;
  /** yyyy-mm */
  month: string;
  today: string;
  selected: string | null;
  counts: ReadonlyMap<string, number>;
  onMonth: (month: string) => void;
  onSelect: (day: string | null) => void;
}) {
  const { theme, month, today, selected, counts, onMonth, onSelect } = props;
  const { colors } = theme;
  const weeks = useMemo(() => monthWeeks(month), [month]);
  const inMonth = weeks.flat().map((day) => (day ? (counts.get(day) ?? 0) : 0));
  const max = Math.max(1, ...inMonth);
  const total = inMonth.reduce((sum, count) => sum + count, 0);

  const arrow = (icon: string, label: string, by: number, disabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onMonth(shiftMonth(month, by))}
      style={{ padding: 6, opacity: disabled ? 0.3 : 1 }}
    >
      <Icon name={icon} size={14} color={colors.foreground} />
    </Pressable>
  );

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {arrow("ChevronLeft", "Previous month", -1, false)}
        <Text style={{ flex: 1, textAlign: "center", color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
          {dayDate(`${month}-01`).toLocaleDateString(undefined, { year: "numeric", month: "long" })}
          <Text style={{ color: colors.foregroundMuted, fontWeight: "400" }}>{`  ${total}`}</Text>
        </Text>
        {arrow("ChevronRight", "Next month", 1, month >= today.slice(0, 7))}
      </View>
      <View style={{ flexDirection: "row" }}>
        {WEEKDAYS.map((day) => (
          <Text key={day} style={{ flex: 1, textAlign: "center", color: colors.foregroundMuted, fontSize: 10 }}>
            {dayDate(day).toLocaleDateString(undefined, { weekday: "short" })}
          </Text>
        ))}
      </View>
      {weeks.map((week, index) => (
        <View key={index} style={{ flexDirection: "row" }}>
          {week.map((day, column) => {
            if (!day) return <View key={column} style={{ flex: 1 }} />;
            const count = counts.get(day) ?? 0;
            const isSelected = day === selected;
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={`${dayDate(day).toLocaleDateString(undefined, { month: "long", day: "numeric" })}, ${count} sessions`}
                accessibilityState={{ selected: isSelected, disabled: count === 0 && !isSelected }}
                disabled={count === 0 && !isSelected}
                onPress={() => onSelect(isSelected ? null : day)}
                style={{ flex: 1, padding: 1 }}
              >
                <View
                  style={{
                    height: 34,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: isSelected || day === today ? colors.accent : "transparent",
                    backgroundColor: isSelected
                      ? colors.accent
                      : count
                        ? withAlpha(colors.accent, 0.1 + 0.35 * (count / max))
                        : "transparent",
                  }}
                >
                  <Text style={{ color: isSelected ? colors.accentForeground : count ? colors.foreground : colors.foregroundMuted, fontSize: 12, opacity: count || isSelected ? 1 : 0.6 }}>
                    {Number(day.slice(8))}
                  </Text>
                  {count ? (
                    <Text style={{ color: isSelected ? colors.accentForeground : colors.foregroundMuted, fontSize: 9, lineHeight: 11 }}>{count}</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
