import { z } from "zod";
import type { TicketStatus } from "../artifacts/board.js";

/** Card, message and audit identifiers. No loopback or local host names are allowed. */
export const cardKey = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/)
  .refine((v) => !/(localhost|127\.|::1)/i.test(v));
/** A single line of display text. URLs and text direction controls are rejected. */
export const cardLine = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (value) =>
      !/(?:localhost|127\.0\.0\.1|\[::1\]|https?:\/\/|[\u202a-\u202e\u2066-\u2069])/i.test(value),
  );
const time = z.iso.datetime({ offset: true });
const version = z.number().int().positive();
const base = {
  schemaVersion: z.literal(1),
  cardId: cardKey,
  cardVersion: version,
  idempotencyKey: cardKey.min(8),
  actorRole: z.enum(["core", "atlas-cluster", "calendar", "system"]),
  riskLevel: z.enum(["low", "medium", "high", "critical"]),
  expiresAt: time,
  auditRef: cardKey,
  fallbackText: cardLine,
  title: cardLine,
  sources: z.array(cardLine).max(4).optional(),
};
const decision = z.enum(["pending", "approved", "rejected", "expired"]);
const item = z.strictObject({
  id: cardKey,
  label: cardLine,
  detail: cardLine.optional(),
  tags: z.array(cardLine).max(4).optional(),
});
export const columns = ["todo", "in_progress", "in_review", "blocked", "done", "wont_do"] as const;
export const ticketStatus = {
  todo: "todo",
  in_progress: "doing",
  in_review: "review",
  blocked: "blocked",
  done: "done",
  wont_do: "closed",
} as const satisfies Record<(typeof columns)[number], TicketStatus>;
export const rideStages = [
  "draft",
  "awaiting_approval",
  "dispatching",
  "driver_assigned",
  "arriving",
  "in_progress",
  "completed",
  "cancelled",
  "expired",
] as const;
type RideStage = (typeof rideStages)[number];
const rideMoves: Record<RideStage, readonly RideStage[]> = {
  draft: ["awaiting_approval", "cancelled", "expired"],
  awaiting_approval: ["dispatching", "cancelled", "expired"],
  dispatching: ["driver_assigned", "cancelled", "expired"],
  driver_assigned: ["arriving", "cancelled"],
  arriving: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
  expired: [],
};
export function canMoveRide(from: RideStage, to: RideStage) {
  return rideMoves[from].includes(to);
}
const masked = cardLine.refine((v) => /[•*]{2,}/.test(v) && !/\d{5}/.test(v));
const event = z
  .strictObject({ label: cardLine, start: time, end: time })
  .refine((x) => Date.parse(x.end) > Date.parse(x.start));
const domain = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
  .refine((v) => !/\.(local|localhost|internal|lan|home)$/.test(v));
export const cardTypes = [
  "approval",
  "selection",
  "location",
  "ride",
  "task_handoff",
  "browser_session",
  "conflict",
] as const;
export type CardType = (typeof cardTypes)[number];
export const cardSchema = z
  .discriminatedUnion("cardType", [
    z.strictObject({
      ...base,
      cardType: z.literal("approval"),
      status: decision,
      impact: cardLine,
      scope: cardLine,
      before: cardLine.optional(),
      after: cardLine,
      operation: z.enum(["ride", "send", "schedule", "browser"]),
    }),
    z.strictObject({
      ...base,
      cardType: z.literal("selection"),
      status: z.enum(["pending", "confirmed", "expired"]),
      mode: z.enum(["single", "multi"]),
      options: z.array(item).min(1).max(30),
      maxSelect: version,
      delegate: z.boolean(),
      selected: z.array(cardKey).max(30).optional(),
    }),
    z.strictObject({
      ...base,
      cardType: z.literal("location"),
      address: cardLine,
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      hours: cardLine.optional(),
      crowd: cardLine.optional(),
    }),
    z.strictObject({
      ...base,
      cardType: z.literal("ride"),
      status: z.enum(rideStages),
      pickup: cardLine,
      dropoff: cardLine,
      fare: cardLine,
      eta: cardLine,
      driver: masked.optional(),
      vehicle: masked.optional(),
      receipt: cardKey.optional(),
    }),
    z.strictObject({
      ...base,
      cardType: z.literal("task_handoff"),
      status: z.enum(["pending", "confirmed", "expired"]),
      summary: cardLine,
      column: z.enum(columns),
    }),
    z.strictObject({
      ...base,
      cardType: z.literal("browser_session"),
      status: z.enum(["locked", "released", "expired"]),
      domain,
      tab: cardLine,
      leaseOwner: cardLine,
    }),
    z.strictObject({
      ...base,
      cardType: z.literal("conflict"),
      status: z.enum(["pending", "confirmed", "expired"]),
      events: z.tuple([event, event]),
    }),
  ])
  .refine((c) => {
    if (c.cardType === "conflict") {
      const [a, b] = c.events;
      return Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
    }
    if (c.cardType !== "selection") return true;
    const ids = new Set(c.options.map((o) => o.id)),
      chosen = c.selected ?? [];
    return (
      ids.size === c.options.length &&
      c.maxSelect <= ids.size &&
      (c.mode !== "single" || c.maxSelect === 1) &&
      chosen.length <= c.maxSelect &&
      new Set(chosen).size === chosen.length &&
      chosen.every((id) => ids.has(id))
    );
  });
export type Card = z.infer<typeof cardSchema>;
export function parseCard(input: unknown) {
  let data = input;
  if (typeof data === "string") {
    try {
      data = data.length <= 65536 ? JSON.parse(data) : null;
    } catch {
      data = null;
    }
  }
  const result = cardSchema.safeParse(data);
  if (result.success) return { card: result.data };
  const fallback = z.object({ fallbackText: cardLine }).safeParse(data);
  return { fallback: fallback.data?.fallbackText };
}
// Never follow a URL supplied in chat. The isolated browser gets only a canonical destination.
export function mapDestination(card: Extract<Card, { cardType: "location" }>) {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", [card.latitude, card.longitude].join(","));
  return url.href;
}
export const actions = [
  "approve",
  "reject",
  "edit",
  "confirm",
  "delegate",
  "map",
  "task",
  "calendar",
  "request",
  "cancel",
  "release",
  "handoff",
  "first",
  "second",
] as const;
export type Action = (typeof actions)[number];
export type Intent = { action: Action; value?: string | string[] };
export function allowed(c: Card, { action: a, value: v }: Intent) {
  if ("status" in c && c.cardType !== "ride" && c.status !== "pending" && c.status !== "locked")
    return false;
  switch (c.cardType) {
    case "approval":
      return (
        a === "approve" ||
        (a === "reject" && (v === undefined || (typeof v === "string" && v.length <= 500))) ||
        (a === "edit" &&
          typeof v === "string" &&
          cardLine.safeParse(v).success &&
          v.trim() !== c.scope)
      );
    case "selection":
      return a === "delegate"
        ? c.delegate
        : a === "confirm" &&
            Array.isArray(v) &&
            v.length > 0 &&
            v.length <= c.maxSelect &&
            new Set(v).size === v.length &&
            v.every((id) => c.options.some((o) => o.id === id));
    case "location":
      return a === "task" || a === "calendar" || (a === "map" && v === mapDestination(c));
    case "ride":
      return a === "request"
        ? c.status === "draft"
        : a === "approve"
          ? c.status === "awaiting_approval"
          : a === "cancel" && canMoveRide(c.status, "cancelled");
    case "task_handoff":
      return a === "task" && columns.some((col) => col === v);
    case "browser_session":
      return a === "release" || a === "handoff";
    case "conflict":
      return a === "first" || a === "second" || a === "task";
  }
}
/** High-risk actions that the UI must confirm a second time before sending. */
export function requiresConfirmation(card: Card, a: Action) {
  return (
    a !== "reject" &&
    (card.cardType === "ride" ||
      card.riskLevel === "high" ||
      card.riskLevel === "critical" ||
      card.cardType === "browser_session" ||
      a === "calendar" ||
      a === "first" ||
      a === "second" ||
      (card.cardType === "approval" && a === "approve"))
  );
}
/** Browser work and map opening must run only on the isolated `sa` route. */
export function isIsolatedCardAction(card: Card, a: Action) {
  return (
    card.cardType === "browser_session" ||
    a === "map" ||
    (card.cardType === "approval" && card.operation === "browser")
  );
}
