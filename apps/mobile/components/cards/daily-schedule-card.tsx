import type {
  DailySchedulePayload,
  ScheduleBlock,
  ScheduleConflict,
} from "@rakazo/chat-ui/daily-schedule";
import { darkTokens, mobileRadius } from "@rakazo/ui-tokens";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

export type DailyScheduleCardProps = {
  payload: DailySchedulePayload;
  loading?: boolean;
  loadingLabel?: string;
  emptyLabel?: string;
  footerAction?: ReactNode;
};

function ConflictBanner({ conflicts }: { conflicts: readonly ScheduleConflict[] }) {
  if (!conflicts.length) return null;
  return (
    <View style={styles.conflictBanner} accessibilityRole="alert">
      <Text style={styles.conflictHeading}>
        {conflicts.length === 1 ? "تعارض زمني مرصود" : `${conflicts.length} تعارضات زمنية`}
      </Text>
      {conflicts.map((conflict) => (
        <View key={conflict.id} style={styles.conflictRow}>
          <Text style={styles.conflictTitles}>{conflict.titles.join(" × ")}</Text>
          <Text style={styles.conflictTime}>{conflict.overlapWindow}</Text>
        </View>
      ))}
    </View>
  );
}

function TimeBlockRow({ block }: { block: ScheduleBlock }) {
  const confirmed = block.status === "confirmed";
  const railColor = block.conflict
    ? darkTokens.warning
    : confirmed
      ? (block.accentColor ?? darkTokens.success)
      : darkTokens.mutedForeground;

  return (
    <View
      style={[
        styles.block,
        confirmed ? styles.blockConfirmed : styles.blockPlanned,
        block.conflict && styles.blockConflict,
        { borderStartColor: railColor },
      ]}
    >
      <View style={styles.blockTop}>
        <Text style={styles.timePrimary}>
          {block.endLabel ? `${block.startLabel} – ${block.endLabel}` : block.startLabel}
        </Text>
        <View style={styles.statusRow}>
          {block.conflict ? (
            <View style={[styles.badge, styles.badgeConflict]}>
              <Text style={styles.badgeConflictText}>متعارض</Text>
            </View>
          ) : null}
          <View style={[styles.badge, confirmed ? styles.badgeConfirmed : styles.badgePlanned]}>
            <Text style={confirmed ? styles.badgeConfirmedText : styles.badgePlannedText}>
              {confirmed ? "مؤكّد" : "مخطّط"}
            </Text>
          </View>
        </View>
      </View>
      <Text style={styles.blockTitle}>{block.title}</Text>
      {block.subtitle ? <Text style={styles.blockSubtitle}>{block.subtitle}</Text> : null}
      {block.category ? <Text style={styles.blockCategory}>{block.category}</Text> : null}
    </View>
  );
}

/**
 * Compact AMOLED time-block stack card for daily schedule & overlaps on mobile.
 * Clearly distinguishes confirmed (solid border) vs. planned (dashed border), highlights
 * overlapping sessions, and shows an Upcoming footer strip without horizontal overflow.
 */
export function DailyScheduleCard({
  payload,
  loading = false,
  loadingLabel = "جارٍ التحميل…",
  emptyLabel = "لا توجد جلسات مجدولة اليوم",
  footerAction,
}: DailyScheduleCardProps) {
  const allConflicts = payload.days.flatMap((day) => day.conflicts);
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{payload.title}</Text>
        {allConflicts.length > 0 ? (
          <View style={[styles.badge, styles.badgeConflict]}>
            <Text style={styles.badgeConflictText}>{allConflicts.length} تعارض</Text>
          </View>
        ) : null}
      </View>

      <ConflictBanner conflicts={allConflicts} />

      {loading ? (
        <Text style={styles.muted}>{loadingLabel}</Text>
      ) : payload.days.length === 0 ? (
        <Text style={styles.muted}>{emptyLabel}</Text>
      ) : (
        payload.days.map((day) => (
          <View key={day.dateKey} style={styles.dayGroup}>
            <View style={styles.dayHeader}>
              <Text style={styles.dayLabel}>{day.dayLabel}</Text>
              <Text style={styles.dayCount}>{day.blocks.length}</Text>
            </View>
            {day.blocks.map((block) => (
              <TimeBlockRow key={block.id} block={block} />
            ))}
          </View>
        ))
      )}

      {payload.upcoming.length > 0 || footerAction ? (
        <View style={styles.footer}>
          {payload.upcoming.length > 0 ? (
            <View style={styles.upcomingBlock}>
              <Text style={styles.upcomingLabel}>القادم</Text>
              <View style={styles.upcomingStrip}>
                {payload.upcoming.map((item) => (
                  <View
                    key={item.id}
                    style={[
                      styles.upcomingChip,
                      item.status === "confirmed" ? styles.chipConfirmed : styles.chipPlanned,
                    ]}
                  >
                    <Text
                      style={[
                        styles.upcomingTime,
                        item.status === "confirmed" && { color: darkTokens.success },
                      ]}
                    >
                      {item.timeLabel}
                    </Text>
                    <Text numberOfLines={1} style={styles.upcomingTitle}>
                      {item.title}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          {footerAction}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    backgroundColor: darkTokens.surfaceAmoled,
    borderRadius: mobileRadius.group,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: darkTokens.border,
    padding: 14,
    gap: 10,
    direction: "rtl",
  },
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    color: darkTokens.foreground,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "right",
    flexShrink: 1,
  },
  muted: {
    color: darkTokens.mutedForeground,
    fontSize: 13,
    textAlign: "right",
  },
  conflictBanner: {
    borderRadius: mobileRadius.input,
    borderWidth: 1,
    borderColor: "rgba(219, 148, 30, 0.35)",
    backgroundColor: "rgba(219, 148, 30, 0.1)",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  conflictHeading: {
    color: darkTokens.warning,
    fontSize: 12,
    fontWeight: "600",
    textAlign: "right",
  },
  conflictRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  conflictTitles: {
    color: darkTokens.foreground,
    fontSize: 12,
    flexShrink: 1,
    textAlign: "right",
  },
  conflictTime: {
    color: darkTokens.warning,
    fontSize: 11,
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
  },
  dayGroup: {
    gap: 8,
  },
  dayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  dayLabel: {
    color: darkTokens.mutedForeground,
    fontSize: 12,
    fontWeight: "500",
    textAlign: "right",
    flexShrink: 1,
  },
  dayCount: {
    color: darkTokens.faintForeground,
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  block: {
    backgroundColor: darkTokens.surfaceElevated,
    borderRadius: mobileRadius.input,
    borderWidth: 1,
    borderStartWidth: 3,
    padding: 12,
    gap: 4,
  },
  blockConfirmed: {
    borderStyle: "solid",
    borderColor: darkTokens.border,
  },
  blockPlanned: {
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  blockConflict: {
    borderColor: "rgba(219, 148, 30, 0.35)",
    backgroundColor: "rgba(219, 148, 30, 0.05)",
  },
  blockTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  timePrimary: {
    color: darkTokens.mutedForeground,
    fontSize: 12,
    fontWeight: "500",
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
  },
  statusRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 5,
  },
  badge: {
    borderRadius: mobileRadius.pill,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeConfirmed: {
    borderStyle: "solid",
    borderColor: "rgba(63, 162, 102, 0.4)",
    backgroundColor: "rgba(63, 162, 102, 0.12)",
  },
  badgeConfirmedText: {
    color: darkTokens.success,
    fontSize: 11,
    fontWeight: "500",
  },
  badgePlanned: {
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.2)",
    backgroundColor: "rgba(255, 255, 255, 0.03)",
  },
  badgePlannedText: {
    color: darkTokens.mutedForeground,
    fontSize: 11,
    fontWeight: "500",
  },
  badgeConflict: {
    borderStyle: "solid",
    borderColor: "rgba(219, 148, 30, 0.45)",
    backgroundColor: "rgba(219, 148, 30, 0.14)",
  },
  badgeConflictText: {
    color: darkTokens.warning,
    fontSize: 11,
    fontWeight: "500",
  },
  blockTitle: {
    color: darkTokens.foreground,
    fontSize: 14,
    fontWeight: "600",
    textAlign: "right",
  },
  blockSubtitle: {
    color: darkTokens.mutedForeground,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
  },
  blockCategory: {
    color: darkTokens.faintForeground,
    fontSize: 11,
    textAlign: "right",
  },
  footer: {
    borderRadius: mobileRadius.input,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: darkTokens.border,
    backgroundColor: darkTokens.surfaceElevated,
    padding: 10,
    gap: 8,
  },
  upcomingBlock: {
    gap: 6,
  },
  upcomingLabel: {
    color: darkTokens.mutedForeground,
    fontSize: 11,
    fontWeight: "500",
    textAlign: "right",
  },
  upcomingStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  upcomingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: "100%",
    borderRadius: mobileRadius.pill,
    borderWidth: 1,
    backgroundColor: darkTokens.surfaceAmoled,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  chipConfirmed: {
    borderStyle: "solid",
    borderColor: darkTokens.border,
  },
  chipPlanned: {
    borderStyle: "dashed",
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  upcomingTime: {
    color: darkTokens.mutedForeground,
    fontSize: 11,
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
  },
  upcomingTitle: {
    color: darkTokens.foreground,
    fontSize: 11,
    flexShrink: 1,
  },
});
