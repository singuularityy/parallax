import { darkTokens } from "@rakazo/ui-tokens";
import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { NativeSymbol } from "../native/native-symbol";
import type { CalendarAgentProfile, CalendarCardCopy, CalendarEventData } from "./calendar-helpers";
import {
  resolveAgentColor,
  resolveCalendarCopy,
  resolveEventAccent,
  sortCalendarEventsByTime,
} from "./calendar-helpers";
import { EventDetailsModal } from "./event-details-modal";

export type CalendarCardProps = {
  /** Single event payload. */
  event?: CalendarEventData;
  /** Multiple events for the same day. Renders StackedCalendarDayCard when >= 2. */
  events?: readonly CalendarEventData[];
  /** Explicit event/calendar color override. */
  color?: string;
  /** Alias for `color`. */
  accentColor?: string;
  /** Map of agent name or id to real server BotAvatar metadata. */
  agentProfiles?: Record<string, CalendarAgentProfile>;
  locale?: string;
  copy?: Partial<CalendarCardCopy>;
  onEdit?: (event: CalendarEventData) => void;
  onOpenLink?: (url: string, event: CalendarEventData) => void;
  onRemind?: (event: CalendarEventData, active: boolean) => void;
  /** Optional override when the parent owns the details modal. */
  onPressEvent?: (event: CalendarEventData) => void;
};

/**
 * Compact AMOLED calendar card for a single event.
 * - Square date badge on the right (month bar colored by the agent's `Bot.color`).
 * - Small colored dot (event/task color) beside the title.
 * - Protected LTR time range (`19:45 – 21:45`).
 * - Tapping opens the centered native `EventDetailsModal` (unless `onPressEvent` is provided).
 */
export function CalendarCard({
  event,
  events,
  color,
  accentColor,
  agentProfiles,
  locale,
  copy: copyOverride,
  onEdit,
  onOpenLink,
  onRemind,
  onPressEvent,
}: CalendarCardProps) {
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventData | null>(null);

  if (events && events.length >= 2) {
    return (
      <StackedCalendarDayCard
        events={events}
        color={color}
        accentColor={accentColor}
        agentProfiles={agentProfiles}
        locale={locale}
        copy={copyOverride}
        onEdit={onEdit}
        onOpenLink={onOpenLink}
        onRemind={onRemind}
        onPressEvent={onPressEvent}
      />
    );
  }

  const single = event ?? events?.[0];
  if (!single) return null;

  const copy = resolveCalendarCopy(single, locale, copyOverride);
  const taskColor = resolveEventAccent(single, color, accentColor) ?? darkTokens.primary;
  const primaryAgent = single.agents?.[0] ?? single.participants?.[0];
  const agentColor = resolveAgentColor(primaryAgent, agentProfiles, taskColor);

  const handlePress = () => {
    if (onPressEvent) onPressEvent(single);
    else setSelectedEvent(single);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${single.title} ${single.time_range}`}
        onPress={handlePress}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      >
        <View style={styles.dateBadge}>
          <View style={[styles.monthBar, { backgroundColor: agentColor }]}>
            <Text style={styles.monthText} numberOfLines={1}>
              {single.month_label}
            </Text>
          </View>
          <View style={styles.dayBox}>
            <Text style={styles.dayNumber}>{single.day_number}</Text>
          </View>
        </View>

        <View style={styles.content}>
          {single.label || copy.defaultLabel ? (
            <Text style={styles.eyebrow} numberOfLines={1}>
              {single.label ?? copy.defaultLabel}
            </Text>
          ) : null}

          <View style={styles.titleRow}>
            <View style={[styles.dot, { backgroundColor: taskColor }]} />
            <Text style={styles.title} numberOfLines={2}>
              {single.title}
            </Text>
          </View>

          <Text style={styles.ltrTime}>{single.time_range}</Text>

          {single.description ? (
            <Text style={styles.description} numberOfLines={2}>
              {single.description}
            </Text>
          ) : null}
        </View>
      </Pressable>

      {!onPressEvent ? (
        <EventDetailsModal
          visible={selectedEvent !== null}
          event={selectedEvent}
          color={color}
          accentColor={accentColor}
          agentProfiles={agentProfiles}
          locale={locale}
          copy={copyOverride}
          onClose={() => setSelectedEvent(null)}
          onEdit={onEdit}
          onOpenLink={onOpenLink}
          onRemind={onRemind}
        />
      ) : null}
    </>
  );
}

export type StackedCalendarDayCardProps = {
  events: readonly CalendarEventData[];
  color?: string;
  accentColor?: string;
  agentProfiles?: Record<string, CalendarAgentProfile>;
  locale?: string;
  copy?: Partial<CalendarCardCopy>;
  onEdit?: (event: CalendarEventData) => void;
  onOpenLink?: (url: string, event: CalendarEventData) => void;
  onRemind?: (event: CalendarEventData, active: boolean) => void;
  onPressEvent?: (event: CalendarEventData) => void;
};

/**
 * Stacked Day Card for multiple events on the same day.
 * - Single date badge (agent color month bar + day number).
 * - Chronologically sorted divider-free rows.
 * - When more than 3 events exist, renders the first 2 + `+ X مواعيد أخرى اليوم`.
 */
export function StackedCalendarDayCard({
  events,
  color,
  accentColor,
  agentProfiles,
  locale,
  copy: copyOverride,
  onEdit,
  onOpenLink,
  onRemind,
  onPressEvent,
}: StackedCalendarDayCardProps) {
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventData | null>(null);
  const [dayModalOpen, setDayModalOpen] = useState(false);

  const sorted = useMemo(() => sortCalendarEventsByTime(events), [events]);
  const lead = sorted[0];
  if (!lead) return null;

  const copy = resolveCalendarCopy(lead, locale, copyOverride);
  const leadTaskColor = resolveEventAccent(lead, color, accentColor) ?? darkTokens.primary;
  const primaryAgent = lead.agents?.[0] ?? lead.participants?.[0];
  const agentColor = resolveAgentColor(primaryAgent, agentProfiles, leadTaskColor);

  const hasOverflow = sorted.length > 3;
  const visibleEvents = hasOverflow ? sorted.slice(0, 2) : sorted;
  const hiddenCount = sorted.length - visibleEvents.length;

  const handleRowPress = (item: CalendarEventData) => {
    if (onPressEvent) onPressEvent(item);
    else setSelectedEvent(item);
  };

  return (
    <>
      <View style={styles.card}>
        <View style={styles.dateBadge}>
          <View style={[styles.monthBar, { backgroundColor: agentColor }]}>
            <Text style={styles.monthText} numberOfLines={1}>
              {lead.month_label}
            </Text>
          </View>
          <View style={styles.dayBox}>
            <Text style={styles.dayNumber}>{lead.day_number}</Text>
          </View>
        </View>

        <View style={styles.stackList}>
          {visibleEvents.map((item, index) => {
            const dotColor = resolveEventAccent(item, color, accentColor) ?? darkTokens.primary;
            return (
              <Pressable
                key={`${item.title}-${item.time_range}-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.title} ${item.time_range}`}
                onPress={() => handleRowPress(item)}
                style={({ pressed }) => [styles.stackRow, pressed && styles.stackRowPressed]}
              >
                <View style={styles.stackRowHeader}>
                  <View style={styles.stackTitleWrap}>
                    <View style={[styles.dot, { backgroundColor: dotColor }]} />
                    <Text style={styles.stackTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                  </View>
                  <Text style={styles.stackTime}>{item.time_range}</Text>
                </View>
                {item.description ? (
                  <Text style={styles.stackDescription} numberOfLines={1}>
                    {item.description}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}

          {hasOverflow ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setDayModalOpen(true)}
              style={({ pressed }) => [styles.moreButton, pressed && styles.stackRowPressed]}
            >
              <Text style={styles.moreText}>{copy.moreTodayLabel(hiddenCount)}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Modal
        visible={dayModalOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setDayModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setDayModalOpen(false)} />
          <View style={styles.dayModal}>
            <View style={styles.dayModalHeader}>
              <Text style={styles.dayModalTitle}>
                {`${copy.dayDetailsLabel} · ${lead.day_number} ${lead.month_label}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy.closeDetails}
                hitSlop={10}
                onPress={() => setDayModalOpen(false)}
              >
                <NativeSymbol
                  ios="xmark"
                  android="close"
                  size={16}
                  color={darkTokens.mutedForeground}
                />
              </Pressable>
            </View>
            <ScrollView style={styles.dayModalScroll} contentContainerStyle={styles.dayModalList}>
              {sorted.map((item, index) => {
                const dotColor = resolveEventAccent(item, color, accentColor) ?? darkTokens.primary;
                return (
                  <Pressable
                    key={`day-${item.title}-${item.time_range}-${index}`}
                    accessibilityRole="button"
                    onPress={() => {
                      setDayModalOpen(false);
                      handleRowPress(item);
                    }}
                    style={({ pressed }) => [styles.stackRow, pressed && styles.stackRowPressed]}
                  >
                    <View style={styles.stackRowHeader}>
                      <View style={styles.stackTitleWrap}>
                        <View style={[styles.dot, { backgroundColor: dotColor }]} />
                        <Text style={styles.stackTitle} numberOfLines={2}>
                          {item.title}
                        </Text>
                      </View>
                      <Text style={styles.stackTime}>{item.time_range}</Text>
                    </View>
                    {item.description ? (
                      <Text style={styles.stackDescription} numberOfLines={2}>
                        {item.description}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {!onPressEvent ? (
        <EventDetailsModal
          visible={selectedEvent !== null}
          event={selectedEvent}
          color={color}
          accentColor={accentColor}
          agentProfiles={agentProfiles}
          locale={locale}
          copy={copyOverride}
          onClose={() => setSelectedEvent(null)}
          onEdit={onEdit}
          onOpenLink={onOpenLink}
          onRemind={onRemind}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    padding: 14,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.03)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  cardPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.06)",
  },
  dateBadge: {
    width: 54,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  monthBar: {
    paddingVertical: 3,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  monthText: {
    fontSize: 10,
    fontWeight: "600",
    color: darkTokens.foreground,
  },
  dayBox: {
    paddingVertical: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  dayNumber: {
    fontSize: 22,
    fontWeight: "700",
    color: darkTokens.foreground,
    fontVariant: ["tabular-nums"],
  },
  content: {
    flex: 1,
    gap: 4,
  },
  eyebrow: {
    fontSize: 12,
    color: darkTokens.mutedForeground,
    textAlign: "left",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    flexShrink: 0,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: darkTokens.foreground,
    writingDirection: "auto",
    textAlign: "left",
  },
  ltrTime: {
    fontSize: 14,
    fontWeight: "600",
    color: darkTokens.foreground,
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
    alignSelf: "flex-start",
    paddingTop: 2,
  },
  description: {
    fontSize: 13,
    color: darkTokens.mutedForeground,
    lineHeight: 18,
    writingDirection: "auto",
    textAlign: "left",
  },
  stackList: {
    flex: 1,
    gap: 10,
  },
  stackRow: {
    borderRadius: 8,
    paddingVertical: 2,
    paddingHorizontal: 4,
    gap: 2,
  },
  stackRowPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.06)",
  },
  stackRowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  stackTitleWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  stackTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: darkTokens.foreground,
    writingDirection: "auto",
    textAlign: "left",
  },
  stackTime: {
    fontSize: 12,
    fontWeight: "500",
    color: darkTokens.foreground,
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  stackDescription: {
    fontSize: 12,
    color: darkTokens.mutedForeground,
    paddingStart: 14,
    writingDirection: "auto",
    textAlign: "left",
  },
  moreButton: {
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 4,
    alignSelf: "flex-start",
  },
  moreText: {
    fontSize: 12,
    fontWeight: "500",
    color: darkTokens.mutedForeground,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  dayModal: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "75%",
    borderRadius: 16,
    backgroundColor: darkTokens.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    padding: 18,
    gap: 14,
  },
  dayModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  dayModalTitle: {
    fontSize: 16,
    fontWeight: "600",
    color: darkTokens.foreground,
    textAlign: "left",
  },
  dayModalScroll: {
    flexGrow: 0,
  },
  dayModalList: {
    gap: 12,
  },
});
