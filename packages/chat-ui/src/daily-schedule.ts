import type { CalendarEntry } from "@rakazo/contracts";
import { botColors } from "@rakazo/ui-tokens";

export type ScheduleBlockStatus = "confirmed" | "planned";

export type ScheduleBlock = {
  id: string;
  title: string;
  subtitle?: string;
  dateKey: string;
  startLabel: string;
  endLabel?: string;
  startMinutes: number;
  endMinutes: number;
  status: ScheduleBlockStatus;
  category?: string;
  accentColor?: string;
  conflict?: boolean;
};

export type ScheduleConflict = {
  id: string;
  dateKey: string;
  dayLabel: string;
  label: string;
  overlapWindow: string;
  blockIds: readonly string[];
  titles: readonly string[];
};

export type ScheduleDayGroup = {
  dateKey: string;
  dayLabel: string;
  blocks: readonly ScheduleBlock[];
  conflicts: readonly ScheduleConflict[];
};

export type UpcomingStripItem = {
  id: string;
  title: string;
  timeLabel: string;
  status: ScheduleBlockStatus;
  dayLabel?: string;
};

export type DailySchedulePayload = {
  title: string;
  days: readonly ScheduleDayGroup[];
  upcoming: readonly UpcomingStripItem[];
};

function formatMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(total)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatClock(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Detects overlapping time blocks within one day and returns grouped conflict callouts. */
export function detectScheduleOverlaps(
  dateKey: string,
  dayLabel: string,
  blocks: readonly ScheduleBlock[],
): { blocks: ScheduleBlock[]; conflicts: ScheduleConflict[] } {
  const sorted = [...blocks].sort(
    (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
  );
  const conflictingIds = new Set<string>();
  const conflicts: ScheduleConflict[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const current = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j += 1) {
      const next = sorted[j]!;
      if (next.startMinutes >= current.endMinutes) break;
      const overlapStart = Math.max(current.startMinutes, next.startMinutes);
      const overlapEnd = Math.min(current.endMinutes, next.endMinutes);
      if (overlapEnd <= overlapStart) continue;
      conflictingIds.add(current.id);
      conflictingIds.add(next.id);
      conflicts.push({
        id: `${dateKey}:${current.id}:${next.id}`,
        dateKey,
        dayLabel,
        label: "تعارض في المواعيد",
        overlapWindow: `${formatMinutes(overlapStart)} – ${formatMinutes(overlapEnd)}`,
        blockIds: [current.id, next.id],
        titles: [current.title, next.title],
      });
    }
  }

  return {
    blocks: sorted.map((block) =>
      conflictingIds.has(block.id) ? { ...block, conflict: true } : block,
    ),
    conflicts,
  };
}

function entryStatus(entry: CalendarEntry): ScheduleBlockStatus {
  if (entry.source === "meeting" || entry.source === "meeting_booking" || entry.status === "done") {
    return "confirmed";
  }
  return "planned";
}

function entryAccent(entry: CalendarEntry, status: ScheduleBlockStatus): string {
  if (entry.source === "routine") return botColors[3];
  if (status === "confirmed") return botColors[4];
  return botColors[2];
}

function entryCategory(entry: CalendarEntry): string {
  if (entry.source === "routine") return "روتين";
  if (entry.source === "meeting" || entry.source === "meeting_booking") return "اجتماع";
  return "جلسة";
}

/** Converts live `CalendarEntry[]` into a day-grouped time-block payload with overlap detection. */
export function buildDailySchedulePayload(
  entries: readonly CalendarEntry[],
  options: {
    locale?: string;
    title?: string;
    now?: Date;
    upcomingLimit?: number;
  } = {},
): DailySchedulePayload {
  const locale = options.locale ?? "ar";
  const now = options.now ?? new Date();
  const upcomingLimit = options.upcomingLimit ?? 4;
  const dayFormatter = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const byDay = new Map<string, { dayLabel: string; blocks: ScheduleBlock[] }>();
  const futureItems: Array<{ startsAtMs: number; item: UpcomingStripItem }> = [];

  for (const entry of entries) {
    if (entry.status === "cancelled" || entry.allDay) continue;
    const start = new Date(entry.startsAt);
    if (Number.isNaN(start.getTime())) continue;
    const parsedEnd = entry.endsAt ? new Date(entry.endsAt) : null;
    const end =
      parsedEnd && !Number.isNaN(parsedEnd.getTime()) && parsedEnd.getTime() > start.getTime()
        ? parsedEnd
        : new Date(start.getTime() + 30 * 60_000);
    const dateKey = localDateKey(start);
    const dayLabel = dayFormatter.format(start);
    const startMinutes = start.getHours() * 60 + start.getMinutes();
    const rawEndMinutes =
      localDateKey(end) === dateKey ? end.getHours() * 60 + end.getMinutes() : 24 * 60;
    const endMinutes = Math.max(startMinutes + 15, rawEndMinutes);
    const status = entryStatus(entry);
    const block: ScheduleBlock = {
      id: entry.id,
      title: entry.title,
      ...(entry.notes?.trim() ? { subtitle: entry.notes.trim() } : {}),
      dateKey,
      startLabel: formatClock(start),
      endLabel: formatClock(end),
      startMinutes,
      endMinutes,
      status,
      category: entryCategory(entry),
      accentColor: entryAccent(entry, status),
    };
    const group = byDay.get(dateKey);
    if (group) group.blocks.push(block);
    else byDay.set(dateKey, { dayLabel, blocks: [block] });

    if (start.getTime() >= now.getTime()) {
      futureItems.push({
        startsAtMs: start.getTime(),
        item: {
          id: entry.id,
          title: entry.title,
          timeLabel: formatClock(start),
          status,
          dayLabel,
        },
      });
    }
  }

  const days: ScheduleDayGroup[] = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, group]) => {
      const checked = detectScheduleOverlaps(dateKey, group.dayLabel, group.blocks);
      return {
        dateKey,
        dayLabel: group.dayLabel,
        blocks: checked.blocks,
        conflicts: checked.conflicts,
      };
    });

  const upcoming = futureItems
    .sort((a, b) => a.startsAtMs - b.startsAtMs)
    .slice(0, upcomingLimit)
    .map(({ item }) => item);

  return {
    title: options.title ?? "الجدول اليومي والتعارضات",
    days,
    upcoming,
  };
}
