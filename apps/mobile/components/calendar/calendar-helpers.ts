import type { CalendarCardCopy, CalendarEventData } from "@rakazo/chat-ui/calendar-event";
import {
  arabicCalendarCardCopy,
  calendarEventStartMinutes,
  englishCalendarCardCopy,
  formatLocationDisplay,
  isCalendarEventRtl,
  isCalendarFenceLanguage,
  parseCalendarEvent,
  parseCalendarFence,
  resolveCalendarCopy,
  safeCalendarHttpUrl,
  sanitizeAccentColor,
  sortCalendarEventsByTime,
} from "@rakazo/chat-ui/calendar-event";
import type { BotAvatarSet, CalendarEntry } from "@rakazo/contracts";
import { botColors } from "@rakazo/ui-tokens";

export type { CalendarCardCopy, CalendarEventData };
export {
  arabicCalendarCardCopy,
  calendarEventStartMinutes,
  englishCalendarCardCopy,
  formatLocationDisplay,
  isCalendarEventRtl,
  isCalendarFenceLanguage,
  parseCalendarEvent,
  parseCalendarFence,
  resolveCalendarCopy,
  safeCalendarHttpUrl,
  sanitizeAccentColor,
  sortCalendarEventsByTime,
};

export type CalendarAgentProfile = {
  id?: string;
  name?: string;
  color?: string;
  avatarSet?: BotAvatarSet;
};

export type CalendarFilterMode = "all" | "sessions" | "routines";

export const CALENDAR_FILTER_OPTIONS: ReadonlyArray<{
  key: CalendarFilterMode;
  label: string;
}> = [
  { key: "all", label: "الكل" },
  { key: "sessions", label: "جلساتي" },
  { key: "routines", label: "روتين الوكلاء" },
];

export function matchesCalendarFilter(entry: CalendarEntry, mode: CalendarFilterMode): boolean {
  if (mode === "all") return true;
  if (mode === "routines") return entry.source === "routine";
  return entry.source !== "routine";
}

export function resolveEventAccent(
  event: CalendarEventData,
  colorProp?: string,
  accentColorProp?: string,
): string | undefined {
  return (
    sanitizeAccentColor(accentColorProp) ??
    sanitizeAccentColor(colorProp) ??
    sanitizeAccentColor(event.accentColor) ??
    sanitizeAccentColor(event.color) ??
    sanitizeAccentColor(event.accent_color)
  );
}

export function lookupAgentProfile(
  name: string | undefined,
  profiles: Record<string, CalendarAgentProfile> | undefined,
): CalendarAgentProfile | undefined {
  if (!name || !profiles) return undefined;
  const direct = profiles[name];
  if (direct) return direct;
  const lower = name.trim().toLowerCase();
  for (const [key, value] of Object.entries(profiles)) {
    if (key.trim().toLowerCase() === lower || value.name?.trim().toLowerCase() === lower) {
      return value;
    }
  }
  return undefined;
}

export function resolveAgentColor(
  agentName: string | undefined,
  profiles: Record<string, CalendarAgentProfile> | undefined,
  fallback?: string,
): string {
  const profile = lookupAgentProfile(agentName, profiles);
  return sanitizeAccentColor(profile?.color) ?? sanitizeAccentColor(fallback) ?? botColors[3];
}

export function formatDurationArabic(startIso: string, endIso: string | null): string | undefined {
  if (!endIso) return undefined;
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return undefined;
  const totalMinutes = Math.round((endMs - startMs) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} د`;
  if (minutes === 0) {
    if (hours === 1) return "ساعة";
    if (hours === 2) return "ساعتان";
    return `${hours} س`;
  }
  return `${hours} س ${minutes} د`;
}

function formatClock24(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function entrySourceColor(entry: CalendarEntry): string {
  if (entry.source === "routine") return botColors[2];
  if (entry.source === "meeting") return botColors[4];
  return botColors[3];
}

function extractFirstUrl(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  const match = /https?:\/\/[^\s)]+/i.exec(text);
  return match ? safeCalendarHttpUrl(match[0]) : undefined;
}

/** Convert a server `CalendarEntry` into the shared `CalendarEventData` shape. */
export function calendarEntryToEventData(
  entry: CalendarEntry,
  locale: string,
  allDayLabel: string,
  agentName?: string,
  agentColor?: string,
): CalendarEventData {
  const start = new Date(entry.startsAt);
  const end = entry.endsAt ? new Date(entry.endsAt) : null;
  const validStart = !Number.isNaN(start.getTime());
  const validEnd = end !== null && !Number.isNaN(end.getTime());

  const month_label = validStart ? start.toLocaleDateString(locale, { month: "long" }) : "";
  const day_number = validStart ? String(start.getDate()) : "1";
  const date_label = validStart
    ? start.toLocaleDateString(locale, {
        weekday: "long",
        day: "numeric",
        month: "long",
      })
    : undefined;

  const time_range = entry.allDay
    ? allDayLabel
    : validStart && validEnd && end && end.getTime() > start.getTime()
      ? `${formatClock24(start)} – ${formatClock24(end)}`
      : validStart
        ? formatClock24(start)
        : allDayLabel;

  const duration = entry.allDay ? undefined : formatDurationArabic(entry.startsAt, entry.endsAt);
  const location_url = extractFirstUrl(entry.notes);

  return {
    title: entry.title,
    description: entry.notes?.trim() || undefined,
    month_label,
    day_number,
    time_range,
    duration,
    date_label,
    location_url,
    accent_color: sanitizeAccentColor(agentColor) ?? entrySourceColor(entry),
    agents: agentName ? [agentName] : undefined,
    label: entry.source === "routine" ? "روتين الوكيل" : undefined,
  };
}
