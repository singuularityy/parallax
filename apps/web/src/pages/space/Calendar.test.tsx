// @vitest-environment jsdom

import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import type { CalendarEntry, CreateCalendarEntryInput } from "@rakazo/contracts";
import { deferred, flush } from "@rakazo/core/test-async";
import { messages as spanishMessages } from "@rakazo/i18n/locales/es/messages.po";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  notifications: { subscribe: vi.fn() },
  bots: { list: vi.fn() },
  calendar: { range: vi.fn(), createEntry: vi.fn(), updateEntry: vi.fn(), deleteEntry: vi.fn() },
}));

vi.mock("../../lib/query/rpc", () => ({
  rpc: api,
  rpcForSpace: () => api,
  createSpaceRpc: () => api,
  selectedSpaceId: () => null,
}));
vi.mock("../../lib/use-lab", () => ({ useWorkspaceApps: () => [] }));
vi.mock("../../components/WindowChrome", () => ({ WindowChrome: () => null }));

import { CalendarPage } from "./Calendar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
i18n.loadAndActivate({ locale: "en", messages: {} });

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  vi.useRealTimers();
  i18n.loadAndActivate({ locale: "en", messages: {} });
});

const buttons = (text: string) =>
  [...document.querySelectorAll("button")].filter((button) => button.textContent?.trim() === text);

const eventNodes = (title: string) =>
  [
    ...document.querySelectorAll(
      '[role="dialog"] button, .fc-event, [class*="fc-"] a, [class*="fc-"] button, .rk-fc-bidi-title',
    ),
  ].filter((el) => el.textContent?.includes(title));

async function click(text: string) {
  await vi.waitFor(() => expect(buttons(text)).not.toHaveLength(0));
  await act(async () => buttons(text)[0]!.click());
}

async function clickEvent(title: string) {
  await vi.waitFor(() => expect(eventNodes(title)).not.toHaveLength(0));
  await act(async () => {
    const target = eventNodes(title)[0]!;
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;

async function fill(id: string, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input(id),
      value,
    );
    input(id).dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function mount(client = new QueryClient()) {
  api.notifications.subscribe.mockReturnValue(
    (async function* () {
      await new Promise(() => {});
    })(),
  );
  api.bots.list.mockResolvedValue([]);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CalendarPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  return () => {
    act(() => root.unmount());
    container.remove();
  };
}

it("keeps the last day of an all-day entry, on the Monarch calendar and when editing it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 1, 12) });
  const entries: CalendarEntry[] = [];
  api.calendar.range.mockImplementation(async () => [...entries]);
  api.calendar.createEntry.mockImplementation(async (created: CreateCalendarEntryInput) => {
    entries.push({
      id: "rec:1",
      source: "collection",
      title: created.title,
      startsAt: created.startsAt,
      endsAt: created.endsAt ?? null,
      allDay: created.allDay,
      status: "planned",
      notes: null,
      editable: true,
      collectionId: null,
      recordId: "1",
      routineId: null,
      botId: null,
      meetingSessionId: null,
    });
  });
  const unmount = await mount();
  try {
    await click("New");
    await fill("cal-new-title", "Offsite");
    await act(async () => input("cal-new-allday").click());
    await fill("cal-new-start", "2026-06-01");
    await fill("cal-new-end", "2026-06-03");
    await act(async () => input("cal-new-title").form!.requestSubmit());

    await clickEvent("Offsite");
    await click("Edit");
    expect(input("cal-edit-end").value).toBe("2026-06-03");
    const update = deferred<void>();
    api.calendar.updateEntry.mockReturnValue(update.promise);
    await act(async () => input("cal-edit-title").form!.requestSubmit());
    await act(flush);
    expect(input("cal-edit-title").matches(":disabled")).toBe(true);
    await act(async () => update.resolve());
  } finally {
    unmount();
  }
});

it("starts each new event without the times of the one before", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 10, 9) });
  api.calendar.range.mockResolvedValue([]);
  const create = deferred<void>();
  api.calendar.createEntry.mockReset().mockResolvedValue({}).mockReturnValueOnce(create.promise);
  const unmount = await mount();
  try {
    await click("New");
    await fill("cal-new-title", "Offsite");
    await fill("cal-new-end", "2026-06-12T17:00");
    await act(async () => input("cal-new-title").form!.requestSubmit());
    await act(flush);
    expect(input("cal-new-title").matches(":disabled")).toBe(true);
    await act(async () => create.resolve());
    await vi.waitFor(() => expect(input("cal-new-title")).toBeNull());

    vi.setSystemTime(new Date(2026, 5, 10, 14));
    await click("New");
    await fill("cal-new-title", "Lunch");
    await act(async () => input("cal-new-title").form!.requestSubmit());
    expect(api.calendar.createEntry).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: "Lunch",
        startsAt: new Date(2026, 5, 10, 14).toISOString(),
        endsAt: null,
      }),
    );
  } finally {
    unmount();
  }
});

it("filters routines vs personal sessions and switches Monarch views", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 10, 9) });
  const nowIso = new Date(2026, 5, 10, 10).toISOString();
  api.calendar.range.mockResolvedValue([
    {
      id: "rec:1",
      source: "meeting",
      title: "Funding Pitch",
      startsAt: nowIso,
      endsAt: new Date(2026, 5, 10, 11).toISOString(),
      allDay: false,
      status: "planned",
      notes: null,
      editable: false,
      collectionId: null,
      recordId: "1",
      routineId: null,
      botId: null,
      meetingSessionId: null,
    },
    {
      id: "rec:2",
      source: "routine",
      title: "Daily Digest",
      startsAt: nowIso,
      endsAt: null,
      allDay: false,
      status: "planned",
      notes: null,
      editable: false,
      collectionId: null,
      recordId: null,
      routineId: "r-1",
      botId: null,
      meetingSessionId: null,
    },
  ]);
  const unmount = await mount();
  try {
    // Default filter is Personal (hides routine entries)
    await vi.waitFor(() => expect(eventNodes("Funding Pitch").length).toBeGreaterThan(0));
    expect(eventNodes("Daily Digest")).toHaveLength(0);

    // Switch to Routines
    await click("Routines");
    await vi.waitFor(() => expect(eventNodes("Daily Digest").length).toBeGreaterThan(0));
    expect(eventNodes("Funding Pitch")).toHaveLength(0);

    // Switch to All
    await click("All");
    await vi.waitFor(() => {
      expect(eventNodes("Funding Pitch").length).toBeGreaterThan(0);
      expect(eventNodes("Daily Digest").length).toBeGreaterThan(0);
    });

    // Switch Monarch views (dayGridWeek -> listWeek -> dayGridMonth)
    const clickTab = async (label: string) => {
      await vi.waitFor(() => {
        const matches = [
          ...document.querySelectorAll('[data-slot="tabs-trigger"], [role="tab"]'),
        ].filter((el) => el.textContent?.trim() === label);
        expect(matches.length).toBeGreaterThan(0);
      });
      const tab = [...document.querySelectorAll('[data-slot="tabs-trigger"], [role="tab"]')].find(
        (el) => el.textContent?.trim() === label,
      ) as HTMLElement;
      await act(async () => tab.click());
    };
    await clickTab("Weekly");
    await clickTab("List");
    await clickTab("Monthly");
  } finally {
    unmount();
  }
});

async function openEntry() {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 5, 10, 9) });
  const entry: CalendarEntry = {
    id: "rec:1",
    source: "collection",
    title: "Workshop",
    startsAt: new Date(2026, 5, 10, 10).toISOString(),
    endsAt: new Date(2026, 5, 10, 11).toISOString(),
    allDay: false,
    status: "planned",
    notes: "Agenda",
    editable: true,
    collectionId: null,
    recordId: "1",
    routineId: null,
    botId: null,
    meetingSessionId: null,
  };
  api.calendar.range.mockResolvedValue([
    entry,
    { ...entry, id: "rec:2", recordId: "2", title: "Lunch" },
  ]);
  const client = new QueryClient();
  const unmount = await mount(client);
  await clickEvent("Workshop");
  return { unmount, entry, client };
}

it("discards cancelled changes before editing the same entry again", async () => {
  const { unmount } = await openEntry();
  try {
    await click("Edit");
    await fill("cal-edit-title", "Discard");
    await act(async () => input("cal-edit-allday").click());
    await click("Cancel");
    await click("Edit");
    expect(input("cal-edit-title").value).toBe("Workshop");
    expect(input("cal-edit-end").value).toBe("2026-06-10T11:00");
  } finally {
    unmount();
  }
});

it("opens the latest version after a range refresh while reading details", async () => {
  const { unmount, entry, client } = await openEntry();
  try {
    api.calendar.range.mockResolvedValue([{ ...entry, title: "Revised", notes: "Updated" }]);
    await act(async () => client.refetchQueries());
    await vi.waitFor(() => expect(eventNodes("Revised").length).toBeGreaterThan(0));
    await click("Edit");
    expect(input("cal-edit-title").value).toBe("Revised");
    expect(input("cal-edit-notes").value).toBe("Updated");
  } finally {
    unmount();
  }
});

it("keeps local changes during refresh and reads refreshed data after Cancel", async () => {
  const { unmount, entry, client } = await openEntry();
  try {
    await click("Edit");
    await fill("cal-edit-title", "Draft");
    api.calendar.range.mockResolvedValue([{ ...entry, title: "Remote" }]);
    await act(async () => client.refetchQueries());
    await vi.waitFor(() => expect(eventNodes("Remote").length).toBeGreaterThan(0));
    expect(input("cal-edit-title").value).toBe("Draft");
    await click("Cancel");
    await click("Edit");
    expect(input("cal-edit-title").value).toBe("Remote");
  } finally {
    unmount();
  }
});

it("keeps a pending edit recoverable through a close attempt and failed save", async () => {
  const { unmount } = await openEntry();
  const update = deferred<void>();
  api.calendar.updateEntry.mockReset().mockReturnValueOnce(update.promise).mockResolvedValue({});
  try {
    await click("Edit");
    await fill("cal-edit-title", "Revised");
    await click("Save");
    await click("Close");
    await act(async () => update.reject(new Error("Offline")));
    expect(input("cal-edit-title")?.value).toBe("Revised");
    await click("Save");
    expect(api.calendar.updateEntry).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(input("cal-edit-title")).toBeNull());
  } finally {
    unmount();
  }
});

it("keeps a pending creation recoverable after dismissal and failure", async () => {
  api.calendar.range.mockResolvedValue([]);
  const create = deferred<void>();
  api.calendar.createEntry.mockReset().mockReturnValueOnce(create.promise).mockResolvedValue({});
  const unmount = await mount();
  try {
    await click("New");
    await fill("cal-new-title", "Workshop");
    await click("Save");
    await click("Close");
    await act(async () => create.reject(new Error("Offline")));
    expect(input("cal-new-title")?.value).toBe("Workshop");
    await click("Save");
    expect(api.calendar.createEntry).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(input("cal-new-title")).toBeNull());
  } finally {
    unmount();
  }
});

it("prevents an update while deletion is pending and allows retry after failure", async () => {
  const { unmount } = await openEntry();
  const removal = deferred<void>();
  api.calendar.deleteEntry.mockReturnValueOnce(removal.promise).mockResolvedValue({});
  try {
    await click("Edit");
    await click("Delete");
    const confirm = () =>
      document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-action"]')!;
    await act(async () => confirm().click());
    const cancel = document.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')!;
    await act(async () => cancel.click());
    expect(confirm()).toBeTruthy();
    await act(async () => removal.reject(new Error("Offline")));
    await act(async () => confirm().click());
    await vi.waitFor(() => expect(input("cal-edit-title")).toBeNull());
  } finally {
    unmount();
  }
});

it("follows the active Spanish locale for direction, weekdays, all-day text, and status badge", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 8, 12) });
  i18n.loadAndActivate({ locale: "es", messages: spanishMessages as Messages });
  const title = "Jornada de planificación";
  api.calendar.range.mockResolvedValue([
    {
      id: "rec:es-1",
      source: "collection",
      title,
      startsAt: new Date(2026, 11, 8).toISOString(),
      endsAt: null,
      allDay: true,
      status: "planned",
      notes: null,
      editable: true,
      collectionId: null,
      recordId: "es-1",
      routineId: null,
      botId: null,
      meetingSessionId: null,
    },
  ]);
  const unmount = await mount();
  try {
    const root = document.querySelector(".rk-monarch-calendar")!;
    expect(root.getAttribute("dir")).toBe("ltr");

    const weekdays = Array.from({ length: 7 }, (_, index) =>
      new Intl.DateTimeFormat("es", { weekday: "short" }).format(new Date(2026, 0, 4 + index)),
    );
    await vi.waitFor(() => {
      const headerLeaves = [...document.querySelectorAll("main th *, main [role='columnheader'] *")]
        .filter((el) => el.children.length === 0)
        .map((el) => el.textContent?.trim());
      for (const weekday of weekdays) {
        expect(headerLeaves).toContain(weekday);
      }
      expect(headerLeaves).not.toContain("Sun");
      expect(headerLeaves).not.toContain("الأحد");
    });

    await clickEvent(title);
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    const dialog = document.querySelector('[role="dialog"]')!;
    const allDayMatches = [...dialog.querySelectorAll("*")].filter(
      (el) => el.children.length === 0 && el.textContent?.trim() === "Todo el día",
    );
    expect(allDayMatches).toHaveLength(1);
    expect(dialog.querySelector('[data-slot="badge"]')?.textContent?.trim()).toBe("Programado");
    expect(dialog.textContent).not.toMatch(/\bplanned\b/);
  } finally {
    unmount();
  }
});
