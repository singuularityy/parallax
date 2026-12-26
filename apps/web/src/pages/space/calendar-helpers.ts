import type { I18n } from "@lingui/core";
import type { CalendarEventData } from "@rakazo/chat-ui/calendar-card";
import type { CalendarEntry } from "@rakazo/contracts";

export type CalendarFilterMode = "all" | "sessions" | "routines";

/** Returns true when a calendar entry belongs to an automated agent routine. */
export function isAgentRoutineEntry(entry: CalendarEntry): boolean {
  return entry.source === "routine";
}

export function filterCalendarEntries(
  entries: readonly CalendarEntry[],
  filter: CalendarFilterMode,
): CalendarEntry[] {
  if (filter === "all") return [...entries];
  if (filter === "routines") return entries.filter(isAgentRoutineEntry);
  return entries.filter((entry) => !isAgentRoutineEntry(entry));
}

/** Accent color for an event matching the calm Monarch AMOLED palette. */
export function calendarEntryColor(entry: CalendarEntry): string {
  if (entry.status === "cancelled" || entry.status === "done") return "#52525b";
  if (isAgentRoutineEntry(entry)) return "#8b5cf6";
  if (entry.source === "meeting" || entry.source === "meeting_booking") return "#60a5fa";
  return "#2dd4bf";
}

const HTTP_URL_REGEX = /https?:\/\/[^\s<>)"']+/i;

/** Extract the first HTTP(S) URL from notes if available. */
export function extractEntryUrl(notes: string | null | undefined): string | undefined {
  if (!notes) return undefined;
  const match = HTTP_URL_REGEX.exec(notes);
  return match?.[0];
}

/** Format a concise Arabic/localized duration string from start/end ISO dates. */
export function formatEntryDuration(entry: CalendarEntry): string | undefined {
  if (entry.allDay) return "طوال اليوم";
  if (!entry.endsAt) return undefined;
  const startMs = new Date(entry.startsAt).getTime();
  const endMs = new Date(entry.endsAt).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return undefined;
  const totalMinutes = Math.round((endMs - startMs) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} دقيقة`;
  if (minutes === 0) {
    if (hours === 1) return "ساعة واحدة";
    if (hours === 2) return "ساعتان";
    return `${hours} ساعات`;
  }
  return `${hours} س ${minutes} د`;
}

/** Map an internal CalendarEntry into the structured CalendarEventData consumed by CalendarCard. */
export function toCalendarCardEvent(
  entry: CalendarEntry,
  i18n: I18n,
  botName?: string,
): CalendarEventData {
  const start = new Date(entry.startsAt);
  const timeFormat = { hour: "2-digit", minute: "2-digit", hour12: false } as const;
  const monthLabel = i18n.date(start, { month: "long" });
  const dayNumber = String(start.getDate());
  const dateLabel = i18n.date(start, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timeRange = entry.allDay
    ? "طوال اليوم"
    : entry.endsAt
      ? `${i18n.date(entry.startsAt, timeFormat)} – ${i18n.date(entry.endsAt, timeFormat)}`
      : i18n.date(entry.startsAt, timeFormat);
  const locationUrl = extractEntryUrl(entry.notes);
  const cleanDescription = entry.notes
    ? (locationUrl ? entry.notes.replace(locationUrl, "") : entry.notes).trim() || undefined
    : undefined;
  const agents = botName ? [botName] : undefined;

  return {
    title: entry.title,
    description: cleanDescription,
    month_label: monthLabel,
    day_number: dayNumber,
    time_range: timeRange,
    duration: formatEntryDuration(entry),
    date_label: dateLabel,
    location_url: locationUrl,
    accent_color: calendarEntryColor(entry),
    label: isAgentRoutineEntry(entry)
      ? "روتين الوكلاء"
      : entry.source === "meeting" || entry.source === "meeting_booking"
        ? "اجتماع"
        : "جلسة",
    agents,
  };
}
