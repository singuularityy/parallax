import type { CalendarEntry } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { buildDailySchedulePayload } from "./daily-schedule.js";

function entry(overrides: Partial<CalendarEntry>): CalendarEntry {
  return {
    id: "e-1",
    source: "collection",
    title: "Session",
    startsAt: "2026-12-26T16:00:00.000Z",
    endsAt: "2026-12-26T17:00:00.000Z",
    allDay: false,
    status: "planned",
    notes: null,
    editable: true,
    collectionId: null,
    recordId: null,
    routineId: null,
    botId: null,
    meetingSessionId: null,
    ...overrides,
  };
}

describe("buildDailySchedulePayload", () => {
  it("groups entries by day, distinguishes confirmed vs planned, and flags overlaps", () => {
    const payload = buildDailySchedulePayload(
      [
        entry({
          id: "misk",
          source: "meeting",
          title: "Misk session",
          startsAt: "2026-12-26T16:00:00.000Z",
          endsAt: "2026-12-26T17:30:00.000Z",
        }),
        entry({
          id: "eng",
          source: "collection",
          title: "Exercises / ENG",
          startsAt: "2026-12-26T17:00:00.000Z",
          endsAt: "2026-12-26T18:00:00.000Z",
          status: "planned",
        }),
        entry({
          id: "cancelled",
          title: "Skipped",
          status: "cancelled",
          startsAt: "2026-12-26T17:00:00.000Z",
          endsAt: "2026-12-26T18:00:00.000Z",
        }),
      ],
      {
        locale: "en-US",
        now: new Date("2026-12-26T15:00:00.000Z"),
      },
    );

    expect(payload.days).toHaveLength(1);
    const day = payload.days[0]!;
    expect(day.blocks).toHaveLength(2);
    expect(day.blocks.find((b) => b.id === "misk")).toMatchObject({
      status: "confirmed",
      conflict: true,
    });
    expect(day.blocks.find((b) => b.id === "eng")).toMatchObject({
      status: "planned",
      conflict: true,
    });
    expect(day.conflicts).toHaveLength(1);
    expect(day.conflicts[0]!.titles).toEqual(["Misk session", "Exercises / ENG"]);
    expect(payload.upcoming.map((item) => item.id)).toEqual(["misk", "eng"]);
  });
});
