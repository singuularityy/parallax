import { darkTokens } from "@rakazo/ui-tokens";
import { useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { BotAvatar } from "../bots/bot-avatar";
import { NativeSymbol } from "../native/native-symbol";
import type { CalendarAgentProfile, CalendarCardCopy, CalendarEventData } from "./calendar-helpers";
import {
  formatLocationDisplay,
  lookupAgentProfile,
  resolveAgentColor,
  resolveCalendarCopy,
  resolveEventAccent,
  safeCalendarHttpUrl,
} from "./calendar-helpers";

export type EventDetailsModalProps = {
  visible: boolean;
  event: CalendarEventData | null;
  color?: string;
  accentColor?: string;
  agentProfiles?: Record<string, CalendarAgentProfile>;
  locale?: string;
  copy?: Partial<CalendarCardCopy>;
  reminded?: boolean;
  onClose: () => void;
  onEdit?: (event: CalendarEventData) => void;
  onOpenLink?: (url: string, event: CalendarEventData) => void;
  onRemind?: (event: CalendarEventData, active: boolean) => void;
};

/**
 * Centered AMOLED modal showing event details with:
 * - Only a subtle vertical accent bar colored by the task/event.
 * - Protected LTR time range + plain muted duration text (no pill/badge).
 * - Clean real BotAvatar next to the agent name (no capsule/border).
 * - Flat rectangular action buttons (soft white primary, dark translucent secondary).
 */
export function EventDetailsModal({
  visible,
  event,
  color,
  accentColor,
  agentProfiles,
  locale,
  copy: copyOverride,
  reminded: controlledReminded,
  onClose,
  onEdit,
  onOpenLink,
  onRemind,
}: EventDetailsModalProps) {
  const [localReminded, setLocalReminded] = useState(false);

  if (!event) return null;

  const copy = resolveCalendarCopy(event, locale, copyOverride);
  const taskColor = resolveEventAccent(event, color, accentColor) ?? darkTokens.primary;
  const safeUrl = safeCalendarHttpUrl(event.location_url);
  const reminded = controlledReminded ?? localReminded;

  const primaryAgentName = event.agents?.[0] ?? event.participants?.[0];
  const primaryAgentProfile = lookupAgentProfile(primaryAgentName, agentProfiles);
  const primaryAgentColor = resolveAgentColor(primaryAgentName, agentProfiles, taskColor);

  const handleOpenLink = () => {
    if (!safeUrl) return;
    if (onOpenLink) {
      onOpenLink(safeUrl, event);
    } else {
      void Linking.openURL(safeUrl).catch(() => undefined);
    }
  };

  const handleRemind = () => {
    const next = !reminded;
    setLocalReminded(next);
    onRemind?.(event, next);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel={copy.closeDetails}
          onPress={onClose}
        />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.header}>
            <View style={styles.headerMain}>
              <View style={[styles.accentBar, { backgroundColor: taskColor }]} />
              <View style={styles.headerText}>
                <Text style={styles.title} numberOfLines={3}>
                  {event.title}
                </Text>
                {event.description ? (
                  <Text style={styles.description} numberOfLines={4}>
                    {event.description}
                  </Text>
                ) : null}
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.closeDetails}
              hitSlop={10}
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, pressed && styles.closeButtonPressed]}
            >
              <NativeSymbol
                ios="xmark"
                android="close"
                size={16}
                color={darkTokens.mutedForeground}
              />
            </Pressable>
          </View>

          <View style={styles.rows}>
            <View style={styles.row}>
              <View style={styles.iconBox}>
                <NativeSymbol
                  ios="clock"
                  android="time-outline"
                  size={16}
                  color={darkTokens.foreground}
                />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.timeLine}>
                  <Text style={styles.ltrTime}>{event.time_range}</Text>
                  {event.duration ? (
                    <Text style={styles.durationText}>{` · ${event.duration}`}</Text>
                  ) : null}
                </Text>
              </View>
            </View>

            {event.date_label ? (
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <NativeSymbol
                    ios="calendar"
                    android="calendar-outline"
                    size={16}
                    color={darkTokens.foreground}
                  />
                </View>
                <Text style={styles.rowValue}>{event.date_label}</Text>
              </View>
            ) : null}

            {event.location_url ? (
              <Pressable
                accessibilityRole={safeUrl ? "link" : "text"}
                disabled={!safeUrl}
                onPress={safeUrl ? handleOpenLink : undefined}
                style={styles.row}
              >
                <View style={styles.iconBox}>
                  <NativeSymbol
                    ios={safeUrl ? "link" : "location"}
                    android={safeUrl ? "link-outline" : "location-outline"}
                    size={16}
                    color={darkTokens.foreground}
                  />
                </View>
                <Text style={[styles.rowValue, safeUrl && styles.linkValue]} numberOfLines={1}>
                  {formatLocationDisplay(event.location_url)}
                </Text>
              </Pressable>
            ) : null}

            {primaryAgentName ? (
              <View style={styles.agentRow}>
                <Text style={styles.agentLabel}>{copy.ownerLabel}</Text>
                <BotAvatar
                  color={primaryAgentColor}
                  identity={primaryAgentProfile?.id ?? primaryAgentName}
                  avatarSet={primaryAgentProfile?.avatarSet}
                  size={18}
                  motion="static"
                />
                <Text style={styles.agentName}>{primaryAgentName}</Text>
              </View>
            ) : null}

            {reminded || event.reminder_label ? (
              <View style={styles.reminderRow}>
                <NativeSymbol
                  ios="bell"
                  android="notifications-outline"
                  size={14}
                  color={darkTokens.mutedForeground}
                />
                <Text style={styles.reminderText}>
                  {reminded ? copy.reminded : event.reminder_label}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={safeUrl ? handleOpenLink : handleRemind}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {safeUrl ? copy.openLink : reminded ? copy.reminded : copy.remind15}
              </Text>
            </Pressable>

            {onEdit ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onEdit(event)}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.secondaryButtonPressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>{copy.edit}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    borderRadius: 16,
    backgroundColor: darkTokens.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    padding: 20,
    gap: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "stretch",
    gap: 12,
  },
  accentBar: {
    width: 3,
    borderRadius: 2,
    minHeight: 24,
  },
  headerText: {
    flex: 1,
    gap: 6,
  },
  title: {
    fontSize: 18,
    fontWeight: "600",
    color: darkTokens.foreground,
    lineHeight: 24,
    writingDirection: "auto",
    textAlign: "left",
  },
  description: {
    fontSize: 14,
    color: darkTokens.mutedForeground,
    lineHeight: 20,
    writingDirection: "auto",
    textAlign: "left",
  },
  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  closeButtonPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },
  rows: {
    gap: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
  },
  timeLine: {
    fontSize: 14,
    color: darkTokens.foreground,
    textAlign: "left",
  },
  ltrTime: {
    fontSize: 14,
    fontWeight: "600",
    color: darkTokens.foreground,
    writingDirection: "ltr",
    fontVariant: ["tabular-nums"],
  },
  durationText: {
    fontSize: 13,
    fontWeight: "400",
    color: darkTokens.mutedForeground,
  },
  rowValue: {
    flex: 1,
    fontSize: 14,
    color: darkTokens.foreground,
    writingDirection: "auto",
    textAlign: "left",
  },
  linkValue: {
    textDecorationLine: "underline",
  },
  agentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 4,
  },
  agentLabel: {
    fontSize: 13,
    color: darkTokens.mutedForeground,
  },
  agentName: {
    fontSize: 14,
    fontWeight: "500",
    color: darkTokens.foreground,
    writingDirection: "auto",
  },
  reminderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  reminderText: {
    fontSize: 13,
    color: darkTokens.mutedForeground,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 4,
  },
  primaryButton: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: darkTokens.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  primaryButtonPressed: {
    backgroundColor: darkTokens.foreground,
    opacity: 0.92,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: darkTokens.surfaceAmoled,
  },
  secondaryButton: {
    height: 40,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  secondaryButtonPressed: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: "500",
    color: darkTokens.foreground,
  },
});
