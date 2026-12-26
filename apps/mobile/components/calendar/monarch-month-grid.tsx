import { localDateKey, startOfDayLocal } from "@rakazo/core";
import { darkTokens } from "@rakazo/ui-tokens";
import { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { NativeSymbol } from "../native/native-symbol";

export type MonarchMonthGridProps = {
  monthAnchor: Date;
  selectedDayKey: string | null;
  eventCountsByDay: ReadonlyMap<string, number>;
  locale: string;
  onSelectDay: (dayKey: string | null) => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
};

const WEEKDAY_LABELS_AR = ["ح", "ن", "ث", "ر", "خ", "ج", "س"];

/**
 * Pure React Native Monarch-style month grid on AMOLED `#09090B`.
 * - Today is highlighted with a soft white circle and dark text (no purple fill).
 * - Selected day uses a subtle white outline (`rgba(255,255,255,0.25)`) + faint white glass tint.
 */
export function MonarchMonthGrid({
  monthAnchor,
  selectedDayKey,
  eventCountsByDay,
  locale,
  onSelectDay,
  onPrevMonth,
  onNextMonth,
}: MonarchMonthGridProps) {
  const todayKey = localDateKey(startOfDayLocal(new Date()));

  const { monthLabel, cells } = useMemo(() => {
    const year = monthAnchor.getFullYear();
    const month = monthAnchor.getMonth();
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const leadingBlanks = first.getDay();

    const list: Array<{ key: string; day: number | null; dateKey: string | null }> = [];
    for (let i = 0; i < leadingBlanks; i++) {
      list.push({ key: `blank-lead-${i}`, day: null, dateKey: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      const dateKey = localDateKey(date);
      list.push({ key: dateKey, day: d, dateKey });
    }
    while (list.length % 7 !== 0) {
      list.push({ key: `blank-trail-${list.length}`, day: null, dateKey: null });
    }

    return {
      monthLabel: first.toLocaleDateString(locale, { month: "long", year: "numeric" }),
      cells: list,
    };
  }, [monthAnchor, locale]);

  const weeks = useMemo(() => {
    const rows: Array<typeof cells> = [];
    for (let i = 0; i < cells.length; i += 7) {
      rows.push(cells.slice(i, i + 7));
    }
    return rows;
  }, [cells]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.monthLabel}>{monthLabel}</Text>
        <View style={styles.navButtons}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="الشهر السابق"
            onPress={onPrevMonth}
            style={({ pressed }) => [styles.navButton, pressed && styles.navButtonPressed]}
          >
            <NativeSymbol
              ios="chevron.right"
              android="chevron-forward"
              size={16}
              color={darkTokens.foreground}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="الشهر التالي"
            onPress={onNextMonth}
            style={({ pressed }) => [styles.navButton, pressed && styles.navButtonPressed]}
          >
            <NativeSymbol
              ios="chevron.left"
              android="chevron-back"
              size={16}
              color={darkTokens.foreground}
            />
          </Pressable>
        </View>
      </View>

      <View style={styles.weekHeaderRow}>
        {WEEKDAY_LABELS_AR.map((label, index) => (
          <View key={`wd-${index}`} style={styles.weekHeaderCell}>
            <Text style={styles.weekHeaderText}>{label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.grid}>
        {weeks.map((week, rowIndex) => (
          <View key={`row-${rowIndex}`} style={styles.weekRow}>
            {week.map((cell) => {
              if (!cell.dateKey || cell.day === null) {
                return <View key={cell.key} style={styles.dayCell} />;
              }
              const isToday = cell.dateKey === todayKey;
              const isSelected = cell.dateKey === selectedDayKey;
              const count = eventCountsByDay.get(cell.dateKey) ?? 0;

              return (
                <Pressable
                  key={cell.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => onSelectDay(isSelected ? null : cell.dateKey)}
                  style={[styles.dayCell, isSelected && styles.dayCellSelected]}
                >
                  <View style={[styles.dayBadge, isToday && styles.dayBadgeToday]}>
                    <Text style={[styles.dayText, isToday && styles.dayTextToday]}>{cell.day}</Text>
                  </View>
                  <View style={styles.dotSlot}>
                    {count > 0 ? (
                      <View style={[styles.eventDot, isToday && styles.eventDotToday]} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 16,
    backgroundColor: darkTokens.surfaceAmoled,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 12,
    gap: 10,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  monthLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: darkTokens.foreground,
  },
  navButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  navButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    alignItems: "center",
    justifyContent: "center",
  },
  navButtonPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  weekHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  weekHeaderCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 2,
  },
  weekHeaderText: {
    fontSize: 12,
    fontWeight: "500",
    color: darkTokens.faintForeground,
  },
  grid: {
    gap: 4,
  },
  weekRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  dayCell: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  dayCellSelected: {
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.25)",
  },
  dayBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  dayBadgeToday: {
    backgroundColor: darkTokens.primary,
  },
  dayText: {
    fontSize: 13,
    fontWeight: "500",
    color: darkTokens.foreground,
    fontVariant: ["tabular-nums"],
  },
  dayTextToday: {
    color: darkTokens.surfaceAmoled,
    fontWeight: "700",
  },
  dotSlot: {
    height: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  eventDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: darkTokens.mutedForeground,
  },
  eventDotToday: {
    backgroundColor: darkTokens.primary,
  },
});
