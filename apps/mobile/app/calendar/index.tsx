import { useLingui } from "@lingui/react/macro";
import type { CalendarEntry } from "@rakazo/contracts";
import { hasLab } from "@rakazo/contracts";
import { addDaysLocal, entryDayKeys, startOfDayLocal } from "@rakazo/core";
import { darkTokens } from "@rakazo/ui-tokens";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { AskBotButton } from "../../components/bots/ask-bot-button";
import { CalendarCard } from "../../components/calendar/calendar-card";
import type {
  CalendarAgentProfile,
  CalendarEventData,
  CalendarFilterMode,
} from "../../components/calendar/calendar-helpers";
import {
  CALENDAR_FILTER_OPTIONS,
  calendarEntryToEventData,
  matchesCalendarFilter,
} from "../../components/calendar/calendar-helpers";
import { EventDetailsModal } from "../../components/calendar/event-details-modal";
import { MonarchMonthGrid } from "../../components/calendar/monarch-month-grid";
import { HeaderAddButtonFallback } from "../../components/native/header-filter-menu";
import { EmptyState } from "../../components/ui/empty-state";
import { LoadFailure } from "../../components/ui/load-failure";
import { LoadingIndicator } from "../../components/ui/loading-indicator";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { errorText } from "../../lib/api/user-error";
import { useCalendarWindow } from "../../lib/calendar/calendar-window";
import { NewCalendarEventSheet } from "../../lib/calendar/new-event-sheet";
import { useDateLocale } from "../../lib/i18n/i18n";
import { useSideInsets } from "../../lib/layout/side-insets";
import { useScreenHeader } from "../../lib/navigation/screen-header";
import { useAppForeground } from "../../lib/platform/app-foreground";
import { queryClient, refreshRpcQueries, rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { useBackToSettings } from "../../lib/settings/back-to-settings";

type MappedDayItem = {
  entry: CalendarEntry;
  event: CalendarEventData;
};

export default function CalendarScreen() {
  useBackToSettings();
  const { t } = useLingui();
  const dateLocale = useDateLocale();
  const router = useRouter();
  const sideInsets = useSideInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [filterMode, setFilterMode] = useState<CalendarFilterMode>("sessions");
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [monthAnchor, setMonthAnchor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [activeItem, setActiveItem] = useState<MappedDayItem | null>(null);
  const [remindedIds, setRemindedIds] = useState<ReadonlySet<string>>(() => new Set());

  const focused = useIsFocused();
  const foreground = useAppForeground();
  const { windowStart, setEventStart, resetWindow } = useCalendarWindow(focused, foreground);

  useScreenHeader({
    action: {
      kind: "icon",
      label: t`New event`,
      symbol: "plus",
      onPress: () => setCreating(true),
      Fallback: HeaderAddButtonFallback,
    },
  });

  const range = useMemo(() => {
    const fromDate = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth(), 1);
    const toDate = new Date(monthAnchor.getFullYear(), monthAnchor.getMonth() + 1, 1);
    return {
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      fromDate,
      toDate,
    };
  }, [monthAnchor]);

  const meQuery = useQuery(rpcQuery("me"), queryClient);
  const collectionsEnabled = hasLab(meQuery.data?.labs, "collections");
  const botsQuery = useQuery(rpcQuery("bots/list"), queryClient);

  const rangeRead = rpcQuery("calendar/range", { from: range.from, to: range.to });
  const query = useScreenQuery(rangeRead);
  useSpaceChanges("collections", () => refreshRpcQueries("calendar/range"), focused);
  useSpaceChanges("routines", () => refreshRpcQueries("calendar/range"), focused);
  useSpaceChanges("meetings", () => refreshRpcQueries("calendar/range"), focused);

  const updateStatus = useSave({
    save: async (input: { recordId: string; status: "done" | "cancelled" }, send) => {
      await send("calendar/updateEntry", input);
    },
    stale: [rangeRead.queryKey],
    onFailed: (cause) => Alert.alert(t`Calendar`, errorText(cause, t`Try again.`)),
  });

  const remove = useSave({
    save: async (recordId: string, send) => {
      await send("calendar/deleteEntry", { recordId });
    },
    stale: [rangeRead.queryKey],
    onFailed: (cause) => Alert.alert(t`Calendar`, errorText(cause, t`Try again.`)),
  });

  const { agentProfiles, botById } = useMemo(() => {
    const profiles: Record<string, CalendarAgentProfile> = {};
    const byId = new Map<string, { name: string; color: string }>();
    for (const bot of botsQuery.data ?? []) {
      const profile: CalendarAgentProfile = {
        id: bot.id,
        name: bot.name,
        color: bot.color,
        avatarSet: bot.avatarSet,
      };
      profiles[bot.name] = profile;
      profiles[bot.id] = profile;
      byId.set(bot.id, { name: bot.name, color: bot.color });
    }
    return { agentProfiles: profiles, botById: byId };
  }, [botsQuery.data]);

  const filteredEntries = useMemo(
    () => (query.data ?? []).filter((entry) => matchesCalendarFilter(entry, filterMode)),
    [query.data, filterMode],
  );

  const allDayLabel = t`All day`;

  const { days, eventCountsByDay, itemByEvent } = useMemo(() => {
    const grouped = new Map<string, MappedDayItem[]>();
    const counts = new Map<string, number>();
    const lookup = new Map<CalendarEventData, MappedDayItem>();
    const lastDay = addDaysLocal(range.toDate, -1);

    for (const entry of filteredEntries) {
      const bot = entry.botId ? botById.get(entry.botId) : undefined;
      const event = calendarEntryToEventData(entry, dateLocale, allDayLabel, bot?.name, bot?.color);
      const mapped: MappedDayItem = { entry, event };
      lookup.set(event, mapped);

      for (const key of entryDayKeys(entry.startsAt, entry.endsAt, [range.fromDate, lastDay])) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const list = grouped.get(key);
        if (list) list.push(mapped);
        else grouped.set(key, [mapped]);
      }
    }

    const sortedDays = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
    return { days: sortedDays, eventCountsByDay: counts, itemByEvent: lookup };
  }, [filteredEntries, range.fromDate, range.toDate, botById, dateLocale, allDayLabel]);

  const visibleDays = useMemo(
    () => (selectedDayKey ? days.filter(([key]) => key === selectedDayKey) : days),
    [days, selectedDayKey],
  );

  function handleEdit(item: MappedDayItem) {
    const { entry } = item;
    const buttons: Array<{
      text: string;
      style?: "default" | "cancel" | "destructive";
      onPress?: () => void;
    }> = [];
    if (entry.editable && entry.recordId) {
      const recordId = entry.recordId;
      if (entry.status !== "done") {
        buttons.push({
          text: t`Mark done`,
          onPress: () => {
            setActiveItem(null);
            updateStatus.run({ recordId, status: "done" });
          },
        });
      }
      buttons.push({
        text: t`Delete`,
        style: "destructive",
        onPress: () => {
          setActiveItem(null);
          remove.run(recordId);
        },
      });
    }
    if (entry.collectionId && collectionsEnabled) {
      const collectionId = entry.collectionId;
      buttons.push({
        text: t`Open in Lists`,
        onPress: () => {
          setActiveItem(null);
          router.push({ pathname: "/collections", params: { collectionId } });
        },
      });
    }
    const full = Platform.OS === "android" && buttons.length === 3;
    Alert.alert(
      entry.title,
      entry.notes ?? undefined,
      full ? buttons : [...buttons, { text: t`Close`, style: "cancel" }],
      { cancelable: true },
    );
  }

  function handleRemind(item: MappedDayItem, active: boolean) {
    setRemindedIds((prev) => {
      const next = new Set(prev);
      if (active) next.add(item.entry.id);
      else next.delete(item.entry.id);
      return next;
    });
  }

  if (query.isPending && !query.data) {
    return (
      <View style={styles.center}>
        <LoadingIndicator />
      </View>
    );
  }

  if (query.error && !query.data) {
    return (
      <View style={[styles.screen, sideInsets]}>
        <LoadFailure
          message={errorText(query.error, t`Could not load calendar.`)}
          onRetry={() => void query.refetch()}
        />
      </View>
    );
  }

  return (
    <>
      <ScrollView
        style={[styles.screen, sideInsets]}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl
            tintColor={darkTokens.foreground}
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              resetWindow();
              void query.refetch().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <View style={styles.filterBar} accessibilityRole="tablist">
          {CALENDAR_FILTER_OPTIONS.map((option) => {
            const active = filterMode === option.key;
            return (
              <Pressable
                key={option.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setFilterMode(option.key)}
                style={[styles.filterTab, active && styles.filterTabActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <MonarchMonthGrid
          monthAnchor={monthAnchor}
          selectedDayKey={selectedDayKey}
          eventCountsByDay={eventCountsByDay}
          locale={dateLocale}
          onSelectDay={setSelectedDayKey}
          onPrevMonth={() => {
            setSelectedDayKey(null);
            setMonthAnchor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
          }}
          onNextMonth={() => {
            setSelectedDayKey(null);
            setMonthAnchor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
          }}
        />

        {visibleDays.length === 0 ? (
          <EmptyState
            title={selectedDayKey ? "لا توجد مواعيد في هذا اليوم" : t`Nothing scheduled`}
            action={{
              label: t`New event`,
              prominence: "primary",
              onPress: () => setCreating(true),
            }}
          >
            <AskBotButton prompt={t`Schedule an event on my calendar for `} />
          </EmptyState>
        ) : (
          <View style={styles.dayCards}>
            {visibleDays.map(([dayKey, items]) => (
              <CalendarCard
                key={dayKey}
                events={items.map((item) => item.event)}
                agentProfiles={agentProfiles}
                locale={dateLocale}
                onPressEvent={(event) => {
                  const found = itemByEvent.get(event);
                  if (found) setActiveItem(found);
                }}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <EventDetailsModal
        visible={activeItem !== null}
        event={activeItem?.event ?? null}
        agentProfiles={agentProfiles}
        locale={dateLocale}
        reminded={activeItem ? remindedIds.has(activeItem.entry.id) : false}
        onClose={() => setActiveItem(null)}
        onOpenLink={(url) => void Linking.openURL(url).catch(() => undefined)}
        onRemind={(_event, active) => {
          if (activeItem) handleRemind(activeItem, active);
        }}
        onEdit={
          activeItem &&
          ((activeItem.entry.editable && activeItem.entry.recordId) ||
            (activeItem.entry.collectionId && collectionsEnabled))
            ? () => handleEdit(activeItem)
            : undefined
        }
      />

      <NewCalendarEventSheet
        visible={creating}
        onClose={() => setCreating(false)}
        onCreated={(savedStartsAt) => {
          const eventDate = new Date(savedStartsAt);
          if (!Number.isNaN(eventDate.getTime())) {
            const eventDay = startOfDayLocal(eventDate);
            setMonthAnchor(new Date(eventDay.getFullYear(), eventDay.getMonth(), 1));
            if (
              eventDay.getTime() < windowStart.getTime() ||
              eventDay.getTime() >= range.toDate.getTime()
            ) {
              setEventStart(eventDate);
            }
          }
          void refreshRpcQueries("calendar/range");
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: darkTokens.surfaceAmoled,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 14,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: darkTokens.surfaceAmoled,
  },
  filterBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    padding: 4,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  filterTab: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  filterTabActive: {
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  filterText: {
    fontSize: 13,
    fontWeight: "500",
    color: darkTokens.mutedForeground,
  },
  filterTextActive: {
    color: darkTokens.foreground,
    fontWeight: "600",
  },
  dayCards: {
    gap: 12,
  },
});
