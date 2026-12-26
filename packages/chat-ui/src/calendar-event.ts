import { sanitizeMarkdownUrl } from "@rakazo/core/user-markdown";
import { containsRtlLetter } from "./text-direction";

/**
 * Structured calendar event payload emitted by bots (e.g. Polaris / Nexus).
 * Keys use snake_case to match the JSON contract directly.
 */
export type CalendarEventData = {
  title: string;
  description?: string;
  month_label: string;
  day_number: string;
  time_range: string;
  duration?: string;
  date_label?: string;
  location_url?: string;
  accent_color?: string;
  /** Alias for `accent_color` used by calendar integrations. */
  accentColor?: string;
  /** Event or calendar color alias (same role as `accent_color`). */
  color?: string;
  label?: string;
  reminder_label?: string;
  agents?: string[];
  participants?: string[];
};

export type CalendarCardCopy = {
  defaultLabel: string;
  openDetails: string;
  closeDetails: string;
  timeLabel: string;
  dateLabel: string;
  locationLabel: string;
  reminderHeading: string;
  agentsHeading: string;
  ownerLabel: string;
  edit: string;
  save: string;
  cancel: string;
  openLink: string;
  remind15: string;
  reminded: string;
  dayDetailsLabel: string;
  moreTodayLabel: (count: number) => string;
  titleField: string;
  descriptionField: string;
  timeField: string;
  durationField: string;
  dateField: string;
  locationField: string;
};

export const arabicCalendarCardCopy: CalendarCardCopy = {
  defaultLabel: "الجلسة القادمة",
  openDetails: "عرض تفاصيل الحدث",
  closeDetails: "إغلاق تفاصيل الحدث",
  timeLabel: "الوقت",
  dateLabel: "التاريخ",
  locationLabel: "الموقع / الرابط",
  reminderHeading: "التنبيه",
  agentsHeading: "المشاركون والوكلاء",
  ownerLabel: "المسؤول:",
  edit: "تعديل",
  save: "حفظ",
  cancel: "إلغاء",
  openLink: "فتح الرابط",
  remind15: "تذكير قبل 15 دقيقة",
  reminded: "تم تفعيل التذكير",
  dayDetailsLabel: "مواعيد اليوم",
  moreTodayLabel: (count) => `+ ${count} مواعيد أخرى اليوم`,
  titleField: "العنوان",
  descriptionField: "الوصف",
  timeField: "الوقت",
  durationField: "المدة",
  dateField: "التاريخ",
  locationField: "الموقع أو الرابط",
};

export const englishCalendarCardCopy: CalendarCardCopy = {
  defaultLabel: "Next session",
  openDetails: "View event details",
  closeDetails: "Close event details",
  timeLabel: "Time",
  dateLabel: "Date",
  locationLabel: "Location / Link",
  reminderHeading: "Reminder",
  agentsHeading: "Participants & agents",
  ownerLabel: "Owner:",
  edit: "Edit",
  save: "Save",
  cancel: "Cancel",
  openLink: "Open link",
  remind15: "Remind 15 min before",
  reminded: "Reminder set",
  dayDetailsLabel: "Day schedule",
  moreTodayLabel: (count) => `+ ${count} more today`,
  titleField: "Title",
  descriptionField: "Description",
  timeField: "Time",
  durationField: "Duration",
  dateField: "Date",
  locationField: "Location or link",
};

const MAX_PAYLOAD_LENGTH = 8_000;
const MAX_FIELD_LENGTH = 400;
const MAX_LIST_ITEMS = 12;

const NAMED_ACCENTS: Record<string, string> = {
  purple: "#8b5cf6",
  violet: "#8b5cf6",
  mauve: "#a78bfa",
  lavender: "#a78bfa",
  indigo: "#818cf8",
  blue: "#60a5fa",
  teal: "#2dd4bf",
  emerald: "#34d399",
  amber: "#fbbf24",
  rose: "#fb7185",
};

const SAFE_HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_FUNC_COLOR = /^(?:rgb|rgba|hsl|hsla|oklch)\(\s*[0-9.%\s,/+-]+\)$/i;

const EXPLICIT_CALENDAR_FENCES = new Set(["calendar", "calendar-event", "cal-event"]);
const JSON_FENCE_LANGUAGE = "json";

const OPTIONAL_SIGNAL_KEYS = [
  "date_label",
  "duration",
  "location_url",
  "accent_color",
  "description",
  "reminder_label",
  "agents",
  "participants",
  "label",
] as const;

/** Validate an accent color to avoid CSS injection. Returns undefined when unsafe or blank. */
export function sanitizeAccentColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const named = NAMED_ACCENTS[trimmed.toLowerCase()];
  if (named) return named;
  if (SAFE_HEX_COLOR.test(trimmed) || SAFE_FUNC_COLOR.test(trimmed)) return trimmed;
  return undefined;
}

/** Return a safe HTTP(S) URL for `location_url`, or undefined if it is plain text or unsafe. */
export function safeCalendarHttpUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  return sanitizeMarkdownUrl(trimmed, true) ?? undefined;
}

/** Short display label for a location URL (hostname + compact path) or plain location text. */
export function formatLocationDisplay(value: string): string {
  const safeUrl = safeCalendarHttpUrl(value);
  if (!safeUrl) return value;
  try {
    const parsed = new URL(safeUrl);
    const host = parsed.hostname.replace(/^www\./i, "");
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    const combined = `${host}${path}`;
    return combined.length > 42 ? `${combined.slice(0, 39)}...` : combined;
  } catch {
    return value;
  }
}

/** Detect whether an event should lay out RTL based on explicit locale or Arabic/RTL content. */
export function isCalendarEventRtl(event: CalendarEventData, locale?: string): boolean {
  if (locale) {
    const lang = locale.toLowerCase().split("-")[0];
    if (lang === "ar" || lang === "he" || lang === "fa" || lang === "ur") return true;
  }
  const sample = [
    event.title,
    event.description,
    event.month_label,
    event.date_label,
    event.duration,
    event.label,
    event.reminder_label,
  ]
    .filter(Boolean)
    .join(" ");
  return containsRtlLetter(sample);
}

export function resolveCalendarCopy(
  event: CalendarEventData,
  locale?: string,
  override?: Partial<CalendarCardCopy>,
): CalendarCardCopy {
  const base = isCalendarEventRtl(event, locale) ? arabicCalendarCardCopy : englishCalendarCardCopy;
  return override ? { ...base, ...override } : base;
}

function readString(value: unknown, maxLength = MAX_FIELD_LENGTH): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return undefined;
  return trimmed;
}

function readDayNumber(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const int = Math.trunc(value);
    return int >= 1 && int <= 31 ? String(int) : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{1,2}$/.test(trimmed)) return trimmed;
    if (/^[\u0660-\u0669]{1,2}$/.test(trimmed)) return trimmed;
  }
  return undefined;
}

function readStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((item) => readString(item, 80))
    .filter((item): item is string => item !== undefined)
    .slice(0, MAX_LIST_ITEMS);
  return items.length > 0 ? items : undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCalendarObject(
  raw: unknown,
  requireExtraSignal: boolean,
): CalendarEventData | null {
  if (!isPlainRecord(raw)) return null;

  const title = readString(raw.title, 200);
  const month_label = readString(raw.month_label, 40);
  const day_number = readDayNumber(raw.day_number);
  const time_range = readString(raw.time_range, 80);

  if (!title || !month_label || !day_number || !time_range) return null;

  if (requireExtraSignal && !OPTIONAL_SIGNAL_KEYS.some((key) => key in raw && raw[key] != null)) {
    return null;
  }

  const event: CalendarEventData = { title, month_label, day_number, time_range };

  const description = readString(raw.description, 600);
  if (description) event.description = description;

  const duration = readString(raw.duration, 80);
  if (duration) event.duration = duration;

  const date_label = readString(raw.date_label, 120);
  if (date_label) event.date_label = date_label;

  const locationRaw = readString(raw.location_url, 600);
  if (locationRaw) {
    const safeUrl = safeCalendarHttpUrl(locationRaw);
    // Keep plain physical locations, drop dangerous URL schemes like javascript:.
    if (safeUrl) {
      event.location_url = safeUrl;
    } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(locationRaw)) {
      event.location_url = locationRaw;
    }
  }

  const accent = sanitizeAccentColor(
    readString(raw.accent_color, 64) ??
      readString(raw.accentColor, 64) ??
      readString(raw.color, 64),
  );
  if (accent) event.accent_color = accent;

  const label = readString(raw.label, 80);
  if (label) event.label = label;

  const reminder_label = readString(raw.reminder_label, 160);
  if (reminder_label) event.reminder_label = reminder_label;

  const agents = readStringList(raw.agents);
  if (agents) event.agents = agents;

  const participants = readStringList(raw.participants);
  if (participants) event.participants = participants;

  return event;
}

/**
 * Parse a standalone JSON string (from a bot reply) as a calendar event.
 * Strict by default so ordinary JSON responses stay plain text or code blocks.
 */
export function parseCalendarEvent(raw: string | undefined | null): CalendarEventData | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PAYLOAD_LENGTH) return null;
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    return normalizeCalendarObject(JSON.parse(trimmed), true);
  } catch {
    return null;
  }
}

/**
 * Parse a markdown fenced code block as a calendar event.
 * Accepts explicit ```calendar / ```calendar-event fences, or ```json fences
 * containing a valid calendar event payload.
 */
export function parseCalendarFence(
  info: string | undefined | null,
  source: string | undefined | null,
): CalendarEventData | null {
  if (!source) return null;
  const language = (info ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const isExplicit = EXPLICIT_CALENDAR_FENCES.has(language);
  const isJson = language === JSON_FENCE_LANGUAGE;
  if (!isExplicit && !isJson) return null;
  const trimmed = source.trim();
  if (!trimmed || trimmed.length > MAX_PAYLOAD_LENGTH) return null;
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    return normalizeCalendarObject(JSON.parse(trimmed), !isExplicit);
  } catch {
    return null;
  }
}

export function isCalendarFenceLanguage(info: string | undefined | null): boolean {
  const language = (info ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return EXPLICIT_CALENDAR_FENCES.has(language) || language === JSON_FENCE_LANGUAGE;
}

/** Parser offsets identify the fence inside quotes and lists too. Inspect the original source,
 *  since a display-only closing fence must never trigger a rich card or diagram render. */
export function isClosedStreamingFence(
  streamingSource: string | undefined,
  start?: number,
  end?: number,
): boolean {
  if (streamingSource === undefined) return true;
  const fence = start === undefined ? "" : streamingSource.slice(start, end);
  const opening = fence.match(/^(`{3,}|~{3,})/);
  const lastLine = fence.slice(fence.lastIndexOf("\n") + 1);
  const closing = lastLine.match(/^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})[ \t]*$/);
  return Boolean(
    fence.includes("\n") &&
      opening?.[1] &&
      closing?.[1] &&
      opening[1][0] === closing[1][0] &&
      closing[1].length >= opening[1].length,
  );
}

const START_TIME_PATTERN = /(\d{1,2}):(\d{2})/;

/** Extract start time in minutes from midnight (`HH:MM`), or `Infinity` when absent. */
export function calendarEventStartMinutes(timeRange: string): number {
  const match = START_TIME_PATTERN.exec(timeRange);
  if (!match) return Number.POSITIVE_INFINITY;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours > 23 || minutes > 59) {
    return Number.POSITIVE_INFINITY;
  }
  return hours * 60 + minutes;
}

/** Return a chronologically sorted copy of a day's calendar events, preserving order on ties. */
export function sortCalendarEventsByTime(
  events: readonly CalendarEventData[],
): CalendarEventData[] {
  return events
    .map((event, index) => ({ event, index, minutes: calendarEventStartMinutes(event.time_range) }))
    .sort((a, b) => a.minutes - b.minutes || a.index - b.index)
    .map((item) => item.event);
}
