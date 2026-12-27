// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Command, Snapshot } from "./card.web";
import { createCardSession, InteractiveCard } from "./card.web";
import {
  allowed,
  canMoveRide,
  cardSchema,
  mapDestination,
  parseCard,
  rideStages,
  ticketStatus,
} from "./contract";
import { defaultCopy } from "./copy";

const base = {
  schemaVersion: 1,
  cardId: "card-1",
  cardVersion: 1,
  idempotencyKey: "operation-01",
  actorRole: "core",
  riskLevel: "high",
  expiresAt: "2099-01-01T00:00:00Z",
  auditRef: "audit-1",
  fallbackText: "Basic summary",
  title: "Review",
};
const approval = {
  ...base,
  cardType: "approval",
  operation: "send",
  scope: "One recipient",
  impact: "External",
  after: "Draft",
  status: "pending",
};
const selection = {
  ...base,
  cardType: "selection",
  mode: "multi",
  options: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
  ],
  maxSelect: 1,
  delegate: false,
  status: "pending",
};
const location = { ...base, cardType: "location", latitude: 24, longitude: 46, address: "Example" };
const ride = { ...base, cardType: "ride", fare: "20 SAR", eta: "5 min", pickup: "A", dropoff: "B" };
const browser = {
  ...base,
  cardType: "browser_session",
  domain: "example.com",
  tab: "Booking",
  leaseOwner: "Operator",
  status: "locked",
};
const task = {
  ...base,
  cardType: "task_handoff",
  summary: "Review notes",
  column: "in_review",
  status: "pending",
};
const event = { label: "meeting", start: "2030-01-01T00:00:00Z", end: "2030-01-01T01:00:00Z" };
const conflict = {
  ...base,
  cardType: "conflict",
  events: [event, { ...event, label: "routine" }],
  status: "pending",
};
const next = { ...approval, status: "approved", cardVersion: 2, idempotencyKey: "operation-02" };
const initial: Snapshot = {
  card: approval,
  routes: { approve: "app", reject: "app", edit: "app" },
};
const html = (input: unknown) => renderToStaticMarkup(<InteractiveCard input={input} dev />);
it.each([approval, selection, location, browser, task, conflict])(
  "renders $cardType without granting capabilities",
  (card) => {
    const node = document.createElement("div");
    node.innerHTML = html(card);
    expect(node.querySelector("article")).toBeTruthy();
    expect(node.querySelectorAll("button:enabled")).toHaveLength(card === location ? 1 : 0);
  },
);
it.each(["pending", "approved", "rejected", "expired"])("renders %s decisions", (status) => {
  const output = html({ ...approval, status });
  expect(output.toLowerCase()).toContain(status);
  expect(output.includes("<button")).toBe(status === "pending");
});
it("renders confirmed selections and maps the existing board statuses", () => {
  expect(html({ ...selection, status: "confirmed", selected: ["a"] })).toContain("Confirmed");
  expect(ticketStatus.in_review).toBe("review");
  expect(ticketStatus.wont_do).toBe("closed");
});
it.each(rideStages)("marks the current ride step for %s", (status) => {
  const node = document.createElement("div");
  node.innerHTML = html({ ...ride, status });
  expect(
    node.querySelector("[aria-current=step]")?.textContent?.toLowerCase().replaceAll(" ", "_"),
  ).toBe(status);
  expect(canMoveRide(status, "cancelled")).toBe(
    !["completed", "cancelled", "expired"].includes(status),
  );
});
it.each([
  { schemaVersion: 2 },
  { cardVersion: 0 },
  { cardType: "other" },
  { idempotencyKey: "" },
  { idempotencyKey: "bad key!" },
  { mapUrl: "javascript:alert(1)" },
  { routes: { approve: "sa" } },
])("degrades invalid or forged cards to inert text %j", (patch) => {
  const markup = html({ ...approval, ...patch });
  expect(markup).toContain("Basic summary");
  expect(markup).toContain("<details>");
  expect(markup).not.toMatch(/button|javascript:/);
});
it("blocks private endpoints, malformed fences, unsafe maps and duplicate options", () => {
  for (const value of [
    "{",
    { ...browser, domain: "127.0.0.1" },
    { ...selection, options: [selection.options[0], selection.options[0]] },
    { ...location, mapUrl: "https://localhost/" },
    { ...ride, status: "arriving", driver: "Unmasked" },
  ])
    expect(parseCard(value).card).toBeUndefined();
  const c = cardSchema.parse(location);
  if (c.cardType !== "location") throw Error();
  expect(mapDestination(c)).toBe("https://www.google.com/maps/search/?api=1&query=24%2C46");
  expect(allowed(c, { action: "map", value: "javascript:alert(1)" })).toBe(false);
  expect(allowed(cardSchema.parse(selection), { action: "confirm", value: ["a", "b"] })).toBe(
    false,
  );
});
it("refuses non-isolated browser actions even with a grant", async () => {
  const snap: Snapshot = { card: browser, routes: { release: "app" } };
  const submit = vi.fn();
  const s = createCardSession(snap, { read: async () => snap, submit });
  await s.send(s.get().card, { action: "release" }, true);
  expect(submit).not.toHaveBeenCalled();
});
it("rejects expired approvals and stale preflight versions without sending", async () => {
  const submit = vi.fn();
  const s = createCardSession(initial, { read: async () => ({ ...initial, card: next }), submit });
  await s.send(s.get().card, { action: "approve" }, true);
  expect(s.get().phase).toBe("stale");
  const expired = { ...initial, card: { ...approval, expiresAt: "2001-01-01T00:00:00Z" } };
  const old = createCardSession(expired, { read: async () => expired, submit });
  await old.send(old.get().card, { action: "approve" }, true);
  expect(submit).not.toHaveBeenCalled();
});
it("rechecks the route and prevents replay on a changed capability", async () => {
  const submit = vi.fn();
  const s = createCardSession(initial, {
    read: async () => ({ ...initial, routes: { approve: "sa" } }),
    submit,
  });
  await s.send(s.get().card, { action: "approve" }, true);
  expect(s.get().phase).toBe("stale");
  expect(submit).not.toHaveBeenCalled();
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
afterEach(() => vi.unstubAllGlobals());
it.each(["failed", "stale", "conflict"] as const)(
  "reconciles %s on reconnect without resubmission",
  async (outcome) => {
    let snapshot = initial;
    const submit = vi.fn(async () => {
      if (outcome === "failed") throw Error();
      return outcome;
    });
    const s = createCardSession(initial, { read: async () => snapshot, submit });
    const node = document.createElement("div");
    const root = createRoot(node);
    act(() => root.render(<InteractiveCard input={approval} session={s} />));
    await act(async () => s.send(s.get().card, { action: "approve" }, true));
    expect(s.get().phase).toBe(outcome);
    expect(node.textContent).toContain("Retry status check");
    snapshot = { card: next, routes: {} };
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    expect(node.textContent).toContain("Approved");
    expect(submit).toHaveBeenCalledOnce();
    act(() => root.unmount());
  },
);
it("requires a second confirmation, locks across double clicks and sends the expected version once", async () => {
  const { promise: pending, resolve: finish } = deferred<Snapshot>();
  const submit = vi.fn((_cmd: Command) => pending);
  const s = createCardSession(initial, { read: async () => initial, submit });
  const node = document.createElement("div");
  const root = createRoot(node);
  document.body.append(node);
  act(() => root.render(<InteractiveCard input={approval} session={s} locale="ar" />));
  expect(node.querySelector("article")?.dir).toBe("rtl");
  const click = (label: string) =>
    Array.from(node.querySelectorAll("button"))
      .find((b) => b.textContent?.startsWith(label))!
      .click();
  act(() => click("Approve"));
  expect(submit).not.toHaveBeenCalled();
  act(() =>
    node
      .querySelector("form")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  expect(node.querySelector("form")).toBeNull();
  act(() => click("Approve"));
  await act(async () => {
    click("Confirm action");
    click("Confirm action");
  });
  expect(node.querySelector("article")?.getAttribute("aria-busy")).toBe("true");
  expect(submit).toHaveBeenCalledOnce();
  expect(submit.mock.calls[0]?.[0]).toMatchObject({
    action: "approve",
    cardVersion: 1,
    idempotencyKey: base.idempotencyKey,
  });
  await act(async () => finish({ card: next, routes: {} }));
  expect(node.textContent).toContain("Approved");
  act(() => root.unmount());
  node.remove();
});

it("accepts skipped ride updates but cannot reopen a completed ride", async () => {
  const snapshot = (status: string, cardVersion: number) => ({
    card: { ...ride, status, cardVersion, idempotencyKey: `operation-${cardVersion}` },
    routes: {},
  });
  let fresh = snapshot("completed", 5);
  const session = createCardSession(snapshot("dispatching", 2), {
    read: async () => fresh,
    submit: vi.fn(),
  });
  await session.reconcile();
  expect(session.get().card).toMatchObject({ status: "completed" });
  fresh = snapshot("awaiting_approval", 6);
  await session.reconcile();
  expect(session.get()).toMatchObject({ phase: "conflict", card: { status: "completed" } });
});
it("shows and uses the isolated route for a confirmed browser release", async () => {
  const snap: Snapshot = { card: browser, routes: { release: "sa" } };
  const submit = vi.fn(async (_command: Command) => ({
    card: { ...browser, status: "released", cardVersion: 2, idempotencyKey: "operation-02" },
    routes: {},
  }));
  const session = createCardSession(snap, { read: async () => snap, submit });
  const markup = renderToStaticMarkup(<InteractiveCard input={browser} session={session} />);
  expect(markup).toContain(defaultCopy.sa);
  await session.send(session.get().card, { action: "release" });
  expect(submit).not.toHaveBeenCalled();
  await session.send(session.get().card, { action: "release" }, true);
  expect(submit.mock.calls[0]?.[0]).toMatchObject({ route: "sa", action: "release" });
  expect(session.get().phase).toBe("confirmed");
});
it("refuses a success receipt that leaves an approval open", async () => {
  const s = createCardSession(initial, {
    read: async () => initial,
    submit: async () => ({ card: { ...next, status: "pending" }, routes: {} }),
  });
  await s.send(s.get().card, { action: "approve" }, true);
  expect(s.get().phase).toBe("conflict");
});
