import type { MessageFeedEntry, MessageFeedPayload } from "@rakazo/chat-ui/message-feed";
import {
  extractFeedScopes,
  filterFeedEntries,
  mediaChipLabel,
  redactFeedText,
  resolveFeedRailColor,
} from "@rakazo/chat-ui/message-feed";
import { darkTokens, mobileRadius } from "@rakazo/ui-tokens";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export type MessageFeedCardProps = {
  payload: MessageFeedPayload;
  redact?: boolean;
  redactValues?: readonly string[];
  showFilters?: boolean;
  emptyLabel?: string;
};

function FeedRow({
  entry,
  index,
  isLast,
  redact,
  redactValues,
}: {
  entry: MessageFeedEntry;
  index: number;
  isLast: boolean;
  redact: boolean;
  redactValues?: readonly string[];
}) {
  const railColor = resolveFeedRailColor(entry, index);
  const body = redactFeedText(entry.text, { enabled: redact, secretValues: redactValues });

  return (
    <View style={[styles.row, !isLast && styles.rowSpaced, { borderStartColor: railColor }]}>
      <View style={[styles.dot, { backgroundColor: railColor }]} />
      <View style={styles.metaRow}>
        <Text style={styles.time}>{entry.timeLabel}</Text>
        <Text style={styles.sep}>·</Text>
        <Text numberOfLines={1} style={styles.sender}>
          {entry.sender}
        </Text>
        <Text style={styles.sep}>·</Text>
        <View style={styles.scopePill}>
          <Text numberOfLines={1} style={styles.scopeText}>
            {entry.scope}
          </Text>
        </View>
      </View>

      <Text style={[styles.body, entry.muted && styles.bodyMuted]}>{body}</Text>

      {entry.media && entry.media.length > 0 ? (
        <View style={styles.mediaRow}>
          {entry.media.map((chip, chipIndex) => (
            <View key={`${entry.id}-${chip.kind}-${chipIndex}`} style={styles.mediaChip}>
              <Text style={styles.mediaChipText}>{mediaChipLabel(chip)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Vertical thread/timeline card for message logs & feeds on mobile.
 * Uses an RTL start-side accent rail, compact metadata pills, media chips,
 * scope filters, and optional display redaction with zero horizontal overflow.
 */
export function MessageFeedCard({
  payload,
  redact = false,
  redactValues,
  showFilters = true,
  emptyLabel = "لا توجد رسائل في السجل",
}: MessageFeedCardProps) {
  const scopes = useMemo(() => extractFeedScopes(payload.entries), [payload.entries]);
  const [activeScope, setActiveScope] = useState<string | null>(null);
  const [maskEnabled, setMaskEnabled] = useState(redact);
  const effectiveScope = activeScope && scopes.includes(activeScope) ? activeScope : null;
  const visible = useMemo(
    () => filterFeedEntries(payload.entries, effectiveScope),
    [payload.entries, effectiveScope],
  );

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{payload.title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: maskEnabled }}
          onPress={() => setMaskEnabled((current) => !current)}
          style={[styles.filterChip, maskEnabled && styles.filterChipActive]}
        >
          <Text style={[styles.filterText, maskEnabled && styles.filterTextActive]}>
            {maskEnabled ? "مُخفى" : "إخفاء البيانات"}
          </Text>
        </Pressable>
      </View>

      {showFilters && scopes.length > 1 ? (
        <View style={styles.filters}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: effectiveScope === null }}
            onPress={() => setActiveScope(null)}
            style={[styles.filterChip, effectiveScope === null && styles.filterChipActive]}
          >
            <Text style={[styles.filterText, effectiveScope === null && styles.filterTextActive]}>
              الكل
            </Text>
          </Pressable>
          {scopes.map((scope) => {
            const active = effectiveScope === scope;
            return (
              <Pressable
                key={scope}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setActiveScope(scope)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{scope}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {visible.length === 0 ? (
        <Text style={styles.empty}>{emptyLabel}</Text>
      ) : (
        <View style={styles.timeline}>
          {visible.map((entry, index) => (
            <FeedRow
              key={entry.id}
              entry={entry}
              index={index}
              isLast={index === visible.length - 1}
              redact={maskEnabled}
              redactValues={redactValues}
            />
          ))}
        </View>
      )}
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
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  filterChip: {
    borderRadius: mobileRadius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: darkTokens.border,
    backgroundColor: darkTokens.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  filterChipActive: {
    borderColor: darkTokens.foreground,
    backgroundColor: darkTokens.card,
  },
  filterText: {
    color: darkTokens.mutedForeground,
    fontSize: 11,
    fontWeight: "500",
  },
  filterTextActive: {
    color: darkTokens.foreground,
  },
  empty: {
    color: darkTokens.mutedForeground,
    fontSize: 13,
    textAlign: "right",
  },
  timeline: {
    paddingStart: 4,
  },
  row: {
    position: "relative",
    borderStartWidth: 2,
    paddingStart: 12,
    gap: 5,
  },
  rowSpaced: {
    paddingBottom: 14,
  },
  dot: {
    position: "absolute",
    start: -5,
    top: 5,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 5,
  },
  time: {
    color: darkTokens.faintForeground,
    fontSize: 11,
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
  },
  sep: {
    color: darkTokens.faintForeground,
    fontSize: 11,
  },
  sender: {
    color: darkTokens.foreground,
    fontSize: 12,
    fontWeight: "600",
    flexShrink: 1,
  },
  scopePill: {
    borderRadius: mobileRadius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: darkTokens.border,
    backgroundColor: darkTokens.surfaceElevated,
    paddingHorizontal: 7,
    paddingVertical: 1,
    maxWidth: "100%",
  },
  scopeText: {
    color: darkTokens.mutedForeground,
    fontSize: 11,
  },
  body: {
    color: darkTokens.foreground,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "right",
  },
  bodyMuted: {
    color: darkTokens.mutedForeground,
  },
  mediaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingTop: 2,
  },
  mediaChip: {
    borderRadius: mobileRadius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: darkTokens.border,
    backgroundColor: darkTokens.surfaceElevated,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  mediaChipText: {
    color: darkTokens.mutedForeground,
    fontSize: 11,
    fontWeight: "500",
  },
});
