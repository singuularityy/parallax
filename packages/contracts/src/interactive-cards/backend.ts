import * as z from "zod";
import { isBlockedHostname } from "../clients/network-host.js";
import { Id } from "../ids.js";
import type { Action, Card, columns } from "./contract.js";
import {
  actions,
  allowed,
  canMoveRide,
  cardKey,
  cardLine,
  cardSchema,
  cardTypes,
  isIsolatedCardAction,
  mapDestination,
  parseCard,
  requiresConfirmation,
} from "./contract.js";

const cardRouteSchema = z.enum(["app", "sa"]);
export type CardRoute = z.infer<typeof cardRouteSchema>;
const cardActionSchema = z.enum(actions);
const cardIdempotencyKeySchema = cardKey.min(8);

/** Every action route the UI may use. Absent actions are unavailable. */
const cardRoutesSchema = z.strictObject({
  approve: cardRouteSchema.optional(),
  reject: cardRouteSchema.optional(),
  edit: cardRouteSchema.optional(),
  confirm: cardRouteSchema.optional(),
  delegate: cardRouteSchema.optional(),
  map: cardRouteSchema.optional(),
  task: cardRouteSchema.optional(),
  calendar: cardRouteSchema.optional(),
  request: cardRouteSchema.optional(),
  cancel: cardRouteSchema.optional(),
  release: cardRouteSchema.optional(),
  handoff: cardRouteSchema.optional(),
  first: cardRouteSchema.optional(),
  second: cardRouteSchema.optional(),
});
export const cardReadInputSchema = z.strictObject({
  messageId: Id,
  cardId: cardKey,
});

/** One submit command from the bound card session. */
export const cardCommandSchema = z.strictObject({
  messageId: Id,
  cardId: cardKey,
  cardVersion: z.number().int().positive(),
  idempotencyKey: cardIdempotencyKeySchema,
  auditRef: cardKey,
  action: cardActionSchema,
  value: z.union([z.string().max(2048), z.array(cardKey).max(30)]).optional(),
  route: cardRouteSchema,
});
export type CardCommand = z.infer<typeof cardCommandSchema>;
type CardIntentValue = string | string[] | null;

export function normalizeCardIntentValue(
  value: CardCommand["value"] | CardIntentValue,
): CardIntentValue {
  if (value === undefined || value === null) return null;
  return Array.isArray(value) ? [...value] : value;
}

const cardLifecycleEventTypes = [
  "card.issued",
  "approval.approved",
  "approval.rejected",
  "approval.edited",
  "approval.expired",
  "selection.confirmed",
  "selection.delegated",
  "selection.expired",
  "location.map_requested",
  "location.task_requested",
  "location.calendar_requested",
  "ride.requested",
  "ride.approved",
  "ride.cancelled",
  "ride.expired",
  "task_handoff.confirmed",
  "task_handoff.expired",
  "browser_session.released",
  "browser_session.handoff",
  "browser_session.expired",
  "conflict.resolved",
  "conflict.expired",
] as const;
export type CardLifecycleEventType = (typeof cardLifecycleEventTypes)[number];
export const cardLifecycleEventTypeSchema = z.enum(cardLifecycleEventTypes);

const cardLifecycleEventSchema = z.strictObject({
  id: Id,
  type: cardLifecycleEventTypeSchema,
  actorUserId: Id.nullable(),
  cardVersion: z.number().int().positive(),
  detail: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime({ offset: true }),
});
export type CardLifecycleEventView = z.infer<typeof cardLifecycleEventSchema>;

const cardCapabilitySchema = z.strictObject({
  action: cardActionSchema,
  route: cardRouteSchema,
  requiresConfirmation: z.boolean(),
});
type CardCapability = z.infer<typeof cardCapabilitySchema>;

const cardPermissionReasonSchema = z.enum(["ready", "expired", "unavailable", "preview"]);
const cardPermissionsSchema = z.strictObject({
  submit: z.boolean(),
  actions: z.array(cardActionSchema),
  reason: cardPermissionReasonSchema.optional(),
});
type CardPermissions = z.infer<typeof cardPermissionsSchema>;

const cardSnapshotAuthoritativeSchema = z.strictObject({
  mode: z.literal("authoritative"),
  authoritative: z.literal(true),
  serverIssued: z.literal(true),
  messageId: Id,
  cardId: cardKey,
  cardType: z.enum(cardTypes),
  card: cardSchema,
  cardVersion: z.number().int().positive(),
  idempotencyKey: cardIdempotencyKeySchema,
  expiresAt: z.iso.datetime({ offset: true }),
  auditRef: cardKey,
  routes: cardRoutesSchema,
  capabilities: z.array(cardCapabilitySchema),
  permissions: cardPermissionsSchema,
  events: z.array(cardLifecycleEventSchema),
  replayed: z.boolean().optional(),
});
const cardSnapshotPreviewSchema = z.strictObject({
  mode: z.literal("preview"),
  authoritative: z.literal(false),
  serverIssued: z.literal(false),
  messageId: Id,
  cardId: cardKey.nullable(),
  cardType: z.enum(cardTypes).nullable(),
  card: cardSchema.nullable(),
  cardVersion: z.number().int().nonnegative(),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
  auditRef: cardKey.nullable(),
  routes: cardRoutesSchema,
  capabilities: z.array(cardCapabilitySchema).max(0),
  permissions: cardPermissionsSchema,
  events: z.array(cardLifecycleEventSchema).max(0),
  fallbackText: cardLine.optional(),
});
export const cardSnapshotSchema = z.discriminatedUnion("mode", [
  cardSnapshotAuthoritativeSchema,
  cardSnapshotPreviewSchema,
]);
export type CardSnapshot = z.infer<typeof cardSnapshotSchema>;

/** Stable client error codes for card refusals. */
export const CARD_ERROR_CODES = {
  stale: "CARD_STALE",
  conflict: "CARD_CONFLICT",
  expired: "CARD_EXPIRED",
  capabilityDenied: "CARD_CAPABILITY_DENIED",
  previewOnly: "CARD_PREVIEW_ONLY",
  saUnavailable: "CARD_SA_UNAVAILABLE",
} as const;

type CardEffect = "map" | "browser_release" | "browser_handoff" | "browser_approval";
type CardTransition =
  | {
      ok: true;
      card: Card;
      event: CardLifecycleEventType;
      detail: Record<string, unknown>;
      effect?: CardEffect;
    }
  | { ok: false; reason: "expired" | "invalid_transition" };

/**
 * Applies one user intent to a server-issued card. The caller must have checked the current
 * version and capability route before calling it.
 */
export function applyCardIntent(
  card: Card,
  intent: { action: Action; value?: CardCommand["value"] },
  options: { now: number; nextIdempotencyKey: string },
): CardTransition {
  if (Date.parse(card.expiresAt) <= options.now) return { ok: false, reason: "expired" };
  if ("status" in card && card.status === "expired") return { ok: false, reason: "expired" };
  const value = normalizeCardIntentValue(intent.value);
  if (!allowed(card, { action: intent.action, value: value ?? undefined }))
    return { ok: false, reason: "invalid_transition" };
  const bump = {
    cardVersion: card.cardVersion + 1,
    idempotencyKey: options.nextIdempotencyKey,
  };
  let next: unknown;
  let event: CardLifecycleEventType;
  let detail: Record<string, unknown> = {};
  let effect: CardEffect | undefined;
  switch (card.cardType) {
    case "approval":
      if (intent.action === "approve") {
        next = { ...card, ...bump, status: "approved" };
        event = "approval.approved";
      } else if (intent.action === "reject") {
        next = { ...card, ...bump, status: "rejected" };
        event = "approval.rejected";
        detail = { reason: typeof value === "string" ? value : "" };
      } else {
        next = { ...card, ...bump, scope: (value as string).trim() };
        event = "approval.edited";
        detail = { scope: (value as string).trim() };
      }
      if (intent.action === "approve" && card.operation === "browser") effect = "browser_approval";
      break;
    case "selection":
      if (intent.action === "delegate") {
        next = { ...card, ...bump, status: "confirmed" };
        event = "selection.delegated";
      } else {
        const selected = value as string[];
        next = { ...card, ...bump, status: "confirmed", selected };
        event = "selection.confirmed";
        detail = { selected };
      }
      break;
    case "location":
      next = { ...card, ...bump };
      if (intent.action === "map") {
        event = "location.map_requested";
        detail = { url: mapDestination(card) };
        effect = "map";
      } else if (intent.action === "task") {
        event = "location.task_requested";
      } else {
        event = "location.calendar_requested";
      }
      break;
    case "ride": {
      const target =
        intent.action === "request"
          ? "awaiting_approval"
          : intent.action === "approve"
            ? "dispatching"
            : "cancelled";
      if (!canMoveRide(card.status, target)) return { ok: false, reason: "invalid_transition" };
      next = { ...card, ...bump, status: target };
      event =
        intent.action === "request"
          ? "ride.requested"
          : intent.action === "approve"
            ? "ride.approved"
            : "ride.cancelled";
      detail = { from: card.status, to: target };
      break;
    }
    case "task_handoff": {
      const column = value as (typeof columns)[number];
      next = { ...card, ...bump, status: "confirmed", column };
      event = "task_handoff.confirmed";
      detail = { column };
      break;
    }
    case "browser_session":
      if (intent.action === "release") {
        next = { ...card, ...bump, status: "released" };
        event = "browser_session.released";
        effect = "browser_release";
      } else {
        next = { ...card, ...bump, status: "locked" };
        event = "browser_session.handoff";
        effect = "browser_handoff";
      }
      detail = { domain: card.domain, leaseOwner: card.leaseOwner };
      break;
    case "conflict":
      next = { ...card, ...bump, status: "confirmed" };
      event = "conflict.resolved";
      detail = { choice: intent.action };
      break;
  }
  const parsed = cardSchema.safeParse(next);
  if (!parsed.success) return { ok: false, reason: "invalid_transition" };
  return { ok: true, card: parsed.data, event, detail, ...(effect ? { effect } : {}) };
}

/** Returns the expired card when the state machine allows expiry, otherwise null. */
export function expireCard(
  card: Card,
  options: { now: number; nextIdempotencyKey: string },
): Card | null {
  if (Date.parse(card.expiresAt) > options.now) return null;
  if (card.cardType === "location") return null;
  if (card.cardType === "ride") {
    if (!canMoveRide(card.status, "expired")) return null;
  } else if (card.cardType === "browser_session") {
    if (card.status !== "locked") return null;
  } else if (card.status !== "pending") {
    return null;
  }
  const parsed = cardSchema.safeParse({
    ...card,
    status: "expired",
    cardVersion: card.cardVersion + 1,
    idempotencyKey: options.nextIdempotencyKey,
  });
  return parsed.success ? parsed.data : null;
}

export function cardExpiredEventType(card: Card): CardLifecycleEventType | null {
  switch (card.cardType) {
    case "approval":
      return "approval.expired";
    case "selection":
      return "selection.expired";
    case "ride":
      return "ride.expired";
    case "task_handoff":
      return "task_handoff.expired";
    case "browser_session":
      return "browser_session.expired";
    case "conflict":
      return "conflict.expired";
    case "location":
      return null;
  }
}

type CardCapabilities = {
  routes: Partial<Record<Action, CardRoute>>;
  capabilities: CardCapability[];
  actions: Action[];
  permissions: CardPermissions;
  expired: boolean;
};

/**
 * Server-authoritative routes for the actor. Browser and map actions become available only
 * when `saReady` is true for a validated isolated lease; they never fall back to the app route.
 */
export function cardCapabilities(
  card: Card,
  options: { now: number; saReady: boolean },
): CardCapabilities {
  const expired = Date.parse(card.expiresAt) <= options.now;
  const granted: Array<{ action: Action; route: CardRoute }> = [];
  const grant = (action: Action) => {
    if (isIsolatedCardAction(card, action)) {
      if (options.saReady) granted.push({ action, route: "sa" });
      return;
    }
    granted.push({ action, route: "app" });
  };
  if (!expired) {
    switch (card.cardType) {
      case "approval":
        if (card.status === "pending") {
          grant("approve");
          grant("reject");
          grant("edit");
        }
        break;
      case "selection":
        if (card.status === "pending") {
          grant("confirm");
          if (card.delegate) grant("delegate");
        }
        break;
      case "location":
        grant("map");
        grant("task");
        grant("calendar");
        break;
      case "ride":
        if (card.status === "draft") grant("request");
        if (card.status === "awaiting_approval") grant("approve");
        if (canMoveRide(card.status, "cancelled")) grant("cancel");
        break;
      case "task_handoff":
        if (card.status === "pending") grant("task");
        break;
      case "browser_session":
        if (card.status === "locked") {
          grant("release");
          grant("handoff");
        }
        break;
      case "conflict":
        if (card.status === "pending") {
          grant("first");
          grant("second");
          grant("task");
        }
        break;
    }
  }
  const routes: Partial<Record<Action, CardRoute>> = {};
  const capabilities = granted.map(({ action, route }) => {
    routes[action] = route;
    return { action, route, requiresConfirmation: requiresConfirmation(card, action) };
  });
  const available = granted.map(({ action }) => action);
  const reason: CardPermissions["reason"] = expired
    ? "expired"
    : available.length
      ? "ready"
      : "unavailable";
  return {
    routes,
    capabilities,
    actions: available,
    permissions: {
      submit: !expired && available.length > 0,
      actions: available,
      ...(reason === "ready" ? {} : { reason }),
    },
    expired,
  };
}

/**
 * Returns the normalized origin when `raw` is a public HTTPS endpoint for the isolated `sa`
 * browser. Loopback, private, local and metadata hosts are always refused.
 */
export function isValidSaEndpoint(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return null;
  const host = url.hostname;
  if (!host || host.endsWith(".") || host === "0.0.0.0" || host === "[::]") return null;
  if (isBlockedHostname(host)) return null;
  return url.origin;
}

type CardPreviewFence = {
  card: Card | null;
  cardId: string | null;
  fallbackText?: string;
};

const cardFencePattern = /^(?:```|~~~)parallax-card[ \t]*\r?\n([\s\S]*?)^(?:```|~~~)[ \t]*$/gm;

/** Extracts display-only cards from message text. Capabilities are never granted from these. */
export function cardPreviewFences(blocks: unknown): CardPreviewFence[] {
  if (!Array.isArray(blocks)) return [];
  const found: CardPreviewFence[] = [];
  for (const block of blocks) {
    if (!block || typeof block !== "object") continue;
    const entry = block as { kind?: unknown; text?: unknown };
    if (entry.kind !== "text" || typeof entry.text !== "string") continue;
    for (const match of entry.text.matchAll(cardFencePattern)) {
      const raw = match[1] ?? "";
      const parsed = parseCard(raw);
      let cardId: string | null = parsed.card?.cardId ?? null;
      if (!cardId) {
        try {
          const value = raw.length <= 65536 ? (JSON.parse(raw) as unknown) : null;
          if (value && typeof value === "object" && "cardId" in value) {
            const id = (value as { cardId?: unknown }).cardId;
            if (typeof id === "string" && cardKey.safeParse(id).success) cardId = id;
          }
        } catch {
          cardId = null;
        }
      }
      found.push({
        card: parsed.card ?? null,
        cardId,
        ...(parsed.fallback ? { fallbackText: parsed.fallback } : {}),
      });
    }
  }
  return found;
}
