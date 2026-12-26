// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarCard } from "./calendar-card";
import {
  formatLocationDisplay,
  parseCalendarEvent,
  parseCalendarFence,
  safeCalendarHttpUrl,
  sanitizeAccentColor,
} from "./calendar-event";
import { ChatMarkdown } from "./markdown.web";

const sampleEvent = {
  title: "Funding — Misk",
  description: "مراجعة العرض التقديمي وجولة التمويل",
  month_label: "ديسمبر",
  day_number: "25",
  time_range: "19:45 – 21:45",
  duration: "ساعتان",
  date_label: "الجمعة، 25 ديسمبر 2026",
  location_url: "https://meet.google.com/abc-defg-hij",
  accent_color: "#8b5cf6",
  agents: ["Polaris", "Atlas"],
};

describe("calendar event parsing & sanitization", () => {
  it("parses valid standalone JSON and calendar/json fences", () => {
    const json = JSON.stringify(sampleEvent);
    expect(parseCalendarEvent(json)).toEqual(sampleEvent);
    expect(parseCalendarFence("calendar", json)).toEqual(sampleEvent);
    expect(parseCalendarFence("calendar-event", json)).toEqual(sampleEvent);
    expect(parseCalendarFence("json", json)).toEqual(sampleEvent);
  });

  it("ignores non-calendar JSON objects and plain prose", () => {
    expect(parseCalendarEvent("hello world")).toBeNull();
    expect(parseCalendarEvent('{"name":"rakazo","version":"1.0"}')).toBeNull();
    expect(parseCalendarFence("json", '{"title":"ok"}')).toBeNull();
    expect(parseCalendarFence("ts", JSON.stringify(sampleEvent))).toBeNull();
    expect(
      parseCalendarFence(
        "json",
        JSON.stringify({
          title: "Minimal",
          month_label: "ديسمبر",
          day_number: "25",
          time_range: "10:00",
        }),
      ),
    ).toBeNull();
  });

  it("drops unsafe URLs and invalid CSS accent colors", () => {
    expect(safeCalendarHttpUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeCalendarHttpUrl("data:text/html,hi")).toBeUndefined();
    expect(safeCalendarHttpUrl("https://meet.google.com/abc")).toBe("https://meet.google.com/abc");
    expect(formatLocationDisplay("https://www.example.com/room/1")).toBe("example.com/room/1");
    expect(sanitizeAccentColor("red; background:url(x)")).toBeUndefined();
    expect(sanitizeAccentColor("#a78bfa")).toBe("#a78bfa");
    expect(sanitizeAccentColor("mauve")).toBe("#a78bfa");

    const parsed = parseCalendarEvent(
      JSON.stringify({
        ...sampleEvent,
        location_url: "javascript:alert(1)",
        accent_color: "expression(alert(1))",
      }),
    );
    expect(parsed?.location_url).toBeUndefined();
    expect(parsed?.accent_color).toBeUndefined();
  });
});

describe("CalendarCard interactions", () => {
  beforeEach(() => {
    window.matchMedia ??= ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  });

  it("renders compact card in RTL and expands inline to Event Details", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onRemind = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const withoutLink = { ...sampleEvent, location_url: undefined };

    await act(async () => {
      root.render(<CalendarCard event={withoutLink} detailsDisplay="inline" onRemind={onRemind} />);
    });

    const compact = container.querySelector(
      '[data-testid="calendar-card-compact"]',
    ) as HTMLButtonElement | null;
    expect(compact?.getAttribute("dir")).toBe("rtl");
    expect(compact?.textContent).toContain("ديسمبر");
    expect(compact?.textContent).toContain("25");
    expect(compact?.textContent).toContain("Funding — Misk");
    expect(compact?.textContent).toContain("19:45 – 21:45");
    expect(compact?.style.getPropertyValue("--rk-cal-agent")).toBeTruthy();

    await act(async () => {
      compact?.click();
    });

    const details = container.querySelector('[data-testid="calendar-card-details"]');
    expect(details).not.toBeNull();
    expect(details?.textContent).toContain("ساعتان");
    expect(details?.querySelector(".rk-cal-duration-pill")).toBeNull();
    expect(details?.querySelector(".rk-cal-duration-text")?.textContent).toBe("ساعتان");
    expect(details?.querySelector(".rk-cal-chip")).toBeNull();
    expect(details?.querySelector(".rk-cal-agent-item")?.textContent).toContain("Polaris");
    expect(details?.textContent).toContain("Atlas");
    expect(details?.textContent).toContain("تذكير قبل 15 دقيقة");

    const remindBtn = Array.from(details?.querySelectorAll("button") ?? []).find((btn) =>
      btn.textContent?.includes("تذكير قبل 15 دقيقة"),
    );
    await act(async () => {
      remindBtn?.click();
    });
    expect(onRemind).toHaveBeenCalledWith(withoutLink, true);
    expect(remindBtn?.textContent).toContain("تم تفعيل التذكير");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("shows inline reminder toggle alongside Open link when onRemind is provided", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const onRemind = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<CalendarCard mode="details" event={sampleEvent} onRemind={onRemind} />);
    });

    const link = container.querySelector("a.rk-cal-btn-primary");
    expect(link?.textContent).toContain("فتح الرابط");

    const remindBtn = container.querySelector(
      "button.rk-cal-remind-toggle",
    ) as HTMLButtonElement | null;
    expect(remindBtn?.textContent).toContain("تذكير قبل 15 دقيقة");

    await act(async () => {
      remindBtn?.click();
    });
    expect(onRemind).toHaveBeenCalledWith(sampleEvent, true);
    expect(remindBtn?.getAttribute("aria-pressed")).toBe("true");
    expect(remindBtn?.textContent).toContain("تم تفعيل التذكير");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders a stacked day card chronologically with overflow modal when > 3 events", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const dayEvents = [
      {
        ...sampleEvent,
        title: "Evening Pitch",
        time_range: "19:45 – 21:45",
        accent_color: "#60a5fa",
      },
      {
        ...sampleEvent,
        title: "Morning Sync",
        time_range: "08:30 – 09:00",
        accent_color: "#8b5cf6",
      },
      {
        ...sampleEvent,
        title: "Q1 Planning",
        time_range: "11:00 – 12:30",
        accent_color: "#2dd4bf",
      },
      {
        ...sampleEvent,
        title: "Late Review",
        time_range: "22:00 – 22:30",
        accent_color: "#fbbf24",
      },
    ];

    await act(async () => {
      root.render(<CalendarCard events={dayEvents} />);
    });

    const card = container.querySelector('[data-testid="calendar-day-card"]');
    expect(card).not.toBeNull();
    // Single date badge only
    expect(card?.querySelectorAll(".rk-cal-badge")).toHaveLength(1);
    // > 3 events => shows first 2 sorted chronologically
    const rows = Array.from(card?.querySelectorAll('[data-testid="calendar-day-event-row"]') ?? []);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Morning Sync");
    expect(rows[1]?.textContent).toContain("Q1 Planning");

    const moreBtn = card?.querySelector(
      '[data-testid="calendar-day-more-btn"]',
    ) as HTMLButtonElement | null;
    expect(moreBtn?.textContent).toContain("+ 2 مواعيد أخرى اليوم");

    // Clicking "+ 2 مواعيد أخرى اليوم" opens the full day modal with all 4 events
    await act(async () => {
      moreBtn?.click();
    });
    const modal = document.querySelector('[data-testid="calendar-day-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.querySelectorAll('[data-testid="calendar-day-event-row"]')).toHaveLength(4);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("renders calendar fenced JSON blocks automatically inside ChatMarkdown", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const markdown = `\`\`\`calendar\n${JSON.stringify(sampleEvent)}\n\`\`\``;

    await act(async () => {
      root.render(<ChatMarkdown>{markdown}</ChatMarkdown>);
    });

    expect(container.querySelector('[data-testid="calendar-card-compact"]')).not.toBeNull();
    expect(container.querySelector("pre")).toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
