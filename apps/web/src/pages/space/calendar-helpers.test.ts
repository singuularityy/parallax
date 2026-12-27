import { i18n } from "@lingui/core";
import type { CalendarEntry } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  calendarEntryColor,
  extractEntryUrl,
  filterCalendarEntries,
  formatEntryDuration,
  isAgentRoutineEntry,
  toCalendarCardEvent,
} from "./calendar-helpers";

function makeEntry(overrides: Partial<CalendarEntry>): CalendarEntry {
  return {
    id: "rec:1",
    source: "collection",
    title: "Funding",
    startsAt: "2026-12-25T16:45:00.000Z",
    endsAt: "2026-12-25T18:45:00.000Z",
    allDay: false,
    status: "planned",
    notes: "Review deck https://meet.google.com/abc-defg-hij",
    editable: true,
    collectionId: null,
    recordId: "1",
    routineId: null,
    botId: null,
    meetingSessionId: null,
    ...overrides,
  };
}

describe("calendar-helpers", () => {
  it("separates agent routine tasks from personal sessions using entry source", () => {
    const personal = makeEntry({ id: "1", title: "Funding — Misk", source: "meeting" });
    const routineBySource = makeEntry({ id: "2", title: "Daily sync", source: "routine" });
    const routineBriefing = makeEntry({
      id: "3",
      title: "Daily Briefing",
      source: "routine",
    });
    const collectionItem = makeEntry({ id: "4", title: "X radar notes", source: "collection" });

    expect(isAgentRoutineEntry(personal)).toBe(false);
    expect(isAgentRoutineEntry(routineBySource)).toBe(true);
    expect(isAgentRoutineEntry(routineBriefing)).toBe(true);
    expect(isAgentRoutineEntry(collectionItem)).toBe(false);

    const all = [personal, routineBySource, routineBriefing, collectionItem];
    expect(filterCalendarEntries(all, "sessions").map((e) => e.id)).toEqual(["1", "4"]);
    expect(filterCalendarEntries(all, "routines").map((e) => e.id)).toEqual(["2", "3"]);
    expect(filterCalendarEntries(all, "all")).toHaveLength(4);
  });

  it("extracts URLs, formats duration, and maps entries to CalendarCard data", () => {
    i18n.loadAndActivate({ locale: "en", messages: {} });
    const entry = makeEntry({});
    expect(extractEntryUrl(entry.notes)).toBe("https://meet.google.com/abc-defg-hij");
    expect(formatEntryDuration(entry, i18n)).toBe("2 hr");
    expect(formatEntryDuration(makeEntry({ allDay: true }), i18n)).toBe("All day");
    expect(calendarEntryColor(makeEntry({ source: "meeting" }))).toBe("#60a5fa");
    expect(calendarEntryColor(makeEntry({ source: "routine" }))).toBe("#8b5cf6");
    expect(calendarEntryColor(makeEntry({ source: "collection" }))).toBe("#2dd4bf");

    const card = toCalendarCardEvent(entry, i18n, "Polaris");
    expect(card.title).toBe("Funding");
    expect(card.description).toBe("Review deck");
    expect(card.duration).toBe("2 hr");
    expect(card.label).toBe("Entry");
    expect(card.location_url).toBe("https://meet.google.com/abc-defg-hij");
    expect(card.agents).toEqual(["Polaris"]);

    const allDayCard = toCalendarCardEvent(makeEntry({ allDay: true }), i18n, "Polaris", {
      allDay: "Todo el día",
      entry: "Evento",
    });
    expect(allDayCard.time_range).toBe("Todo el día");
    expect(allDayCard.duration).toBeUndefined();
    expect(allDayCard.label).toBe("Evento");

    i18n.loadAndActivate({ locale: "ar", messages: {} });
    expect(formatEntryDuration(entry, i18n)).toBe("2 س");
  });
});
