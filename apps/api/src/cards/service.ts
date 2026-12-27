import { randomUUID } from "node:crypto";
import type { Card, CardLifecycleEventView, CardSnapshot } from "@rakazo/contracts";
import {
  applyCardIntent,
  CARD_ERROR_CODES,
  cardCapabilities,
  cardCommandSchema,
  cardExpiredEventType,
  cardPreviewFences,
  cardReadInputSchema,
  cardSchema,
  expireCard,
  isValidSaEndpoint,
  mapDestination,
  normalizeCardIntentValue,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type {
  InteractiveCardActor,
  InteractiveCardLifecycleInput,
  InteractiveCardLifecycleRecord,
  InteractiveCardMessage,
  InteractiveCardRecord,
  InteractiveCardSaSessionRecord,
  InteractiveCardStore,
} from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import type { SaExecuteAction, SaIsolation } from "./sa-isolation.js";

const EVENT_LIMIT = 50;

function eventView(event: InteractiveCardLifecycleRecord): CardLifecycleEventView {
  return {
    id: event.id,
    type: event.type,
    actorUserId: event.actorUserId,
    cardVersion: event.cardVersion,
    detail: event.detail,
    createdAt: event.createdAt.toISOString(),
  };
}

function authoritativeRecord(
  record: InteractiveCardRecord | null,
  message: InteractiveCardMessage,
  cardId: string,
): record is InteractiveCardRecord {
  return Boolean(
    record?.serverIssued &&
      record.cardId === cardId &&
      record.card.cardId === cardId &&
      record.messageId === message.messageId &&
      record.threadId === message.threadId &&
      record.spaceId === message.spaceId,
  );
}

/** The isolated route is always `sa`. Browser leases require the actor who holds them. */
function saSessionAuthorized(
  session: InteractiveCardSaSessionRecord | null,
  card: Card,
  actor: InteractiveCardActor,
  sa: SaIsolation,
): session is InteractiveCardSaSessionRecord {
  if (!session || !sa.endpoint) return false;
  const endpoint = isValidSaEndpoint(session.endpoint);
  if (!endpoint || endpoint !== sa.endpoint) return false;
  if (
    card.cardType === "browser_session" ||
    (card.cardType === "approval" && card.operation === "browser")
  )
    return session.holderUserId === actor.userId;
  return (
    card.cardType === "location" &&
    (session.holderUserId === null || session.holderUserId === actor.userId)
  );
}

function saSessionUsable(
  session: InteractiveCardSaSessionRecord | null,
  card: Card,
  actor: InteractiveCardActor,
  sa: SaIsolation,
  now: Date,
): session is InteractiveCardSaSessionRecord {
  return Boolean(
    saSessionAuthorized(session, card, actor, sa) &&
      !session.releasedAt &&
      session.expiresAt.getTime() > now.getTime(),
  );
}

function previewSnapshot(
  message: InteractiveCardMessage,
  cardId: string,
  record: InteractiveCardRecord | null,
): CardSnapshot {
  const recordCard =
    record &&
    !record.serverIssued &&
    record.messageId === message.messageId &&
    record.spaceId === message.spaceId &&
    record.card.cardId === cardId
      ? record.card
      : null;
  const fence = recordCard
    ? undefined
    : cardPreviewFences(message.blocks).find((entry) => entry.cardId === cardId);
  if (!recordCard && !fence) throw new IsolationError("Card not found");
  const card = recordCard ?? fence?.card ?? null;
  return {
    mode: "preview",
    authoritative: false,
    serverIssued: false,
    messageId: message.messageId,
    cardId,
    cardType: card?.cardType ?? null,
    card,
    cardVersion: card?.cardVersion ?? 0,
    expiresAt: card?.expiresAt ?? null,
    auditRef: card?.auditRef ?? null,
    routes: {},
    capabilities: [],
    permissions: { submit: false, actions: [], reason: "preview" },
    events: [],
    ...(fence?.fallbackText ? { fallbackText: fence.fallbackText } : {}),
  };
}

/**
 * Authoritative card service. Reads reconcile expiry and never submit an action. Submits check
 * membership, capability route, optimistic version, and atomic idempotency, then emit lifecycle
 * events in the same transaction as the card update.
 */
export function createInteractiveCardService(deps: {
  store: InteractiveCardStore;
  sa: SaIsolation;
  now?: () => Date;
  newId?: () => string;
  newIdempotencyKey?: () => string;
}) {
  const { store, sa } = deps;
  const nowDate = deps.now ?? (() => new Date());
  const newId = deps.newId ?? randomUUID;
  const newIdempotencyKey = deps.newIdempotencyKey ?? randomUUID;

  const snapshot = async (
    record: InteractiveCardRecord,
    actor: InteractiveCardActor,
    now: Date,
    options: {
      replayed?: boolean;
      events?: InteractiveCardLifecycleRecord[];
    } = {},
  ): Promise<CardSnapshot> => {
    const session = await store.findSaSession({
      spaceId: actor.spaceId,
      cardId: record.cardId,
      now,
    });
    const saReady = saSessionUsable(session, record.card, actor, sa, now);
    const capabilities = cardCapabilities(record.card, {
      now: now.getTime(),
      saReady,
    });
    const events =
      options.events ??
      (await store.loadEvents({
        spaceId: actor.spaceId,
        cardId: record.cardId,
        limit: EVENT_LIMIT,
      }));
    return {
      mode: "authoritative",
      authoritative: true,
      serverIssued: true,
      messageId: record.messageId,
      cardId: record.cardId,
      cardType: record.card.cardType,
      card: record.card,
      cardVersion: record.cardVersion,
      idempotencyKey: record.card.idempotencyKey,
      expiresAt: record.card.expiresAt,
      auditRef: record.auditRef,
      routes: capabilities.routes,
      capabilities: capabilities.capabilities,
      permissions: capabilities.permissions,
      events: events.map(eventView),
      ...(options.replayed ? { replayed: true } : {}),
    };
  };

  async function read({
    actor,
    input,
  }: {
    actor: InteractiveCardActor;
    input: unknown;
  }): Promise<CardSnapshot> {
    const now = nowDate();
    const query = cardReadInputSchema.parse(input);
    const message = await store.loadMessageForActor(actor, query.messageId);
    let record = await store.loadCard({
      spaceId: actor.spaceId,
      messageId: query.messageId,
      cardId: query.cardId,
    });
    if (!authoritativeRecord(record, message, query.cardId)) {
      return previewSnapshot(message, query.cardId, record);
    }
    if (Date.parse(record.card.expiresAt) <= now.getTime()) {
      const expired = expireCard(record.card, {
        now: now.getTime(),
        nextIdempotencyKey: newIdempotencyKey(),
      });
      const type = cardExpiredEventType(record.card);
      if (expired && type) {
        const outcome = await store.expire({
          actor,
          messageId: query.messageId,
          cardId: query.cardId,
          expectedVersion: record.cardVersion,
          expectedIdempotencyKey: record.idempotencyKey,
          nextCard: expired,
          lifecycle: {
            type,
            actorUserId: null,
            cardVersion: expired.cardVersion,
            detail: { expiredAt: record.card.expiresAt, reconciled: true },
          },
          now,
          newId,
        });
        if (outcome.kind === "applied" || outcome.kind === "replay") record = outcome.record;
        else
          record =
            (await store.loadCard({
              spaceId: actor.spaceId,
              messageId: query.messageId,
              cardId: query.cardId,
            })) ?? record;
      }
    }
    return snapshot(record, actor, now);
  }

  async function submit({
    actor,
    input,
  }: {
    actor: InteractiveCardActor;
    input: unknown;
  }): Promise<CardSnapshot> {
    const now = nowDate();
    const command = cardCommandSchema.parse(input);
    const message = await store.loadMessageForActor(actor, command.messageId);
    const value = normalizeCardIntentValue(command.value);
    const replayExisting = async (): Promise<CardSnapshot | null> => {
      const existing = await store.loadSubmission({
        spaceId: actor.spaceId,
        actorUserId: actor.userId,
        cardId: command.cardId,
        idempotencyKey: command.idempotencyKey,
      });
      if (!existing) return null;
      const sameCommand =
        existing.messageId === command.messageId &&
        existing.auditRef === command.auditRef &&
        existing.action === command.action &&
        existing.route === command.route &&
        existing.cardVersion === command.cardVersion &&
        JSON.stringify(existing.value) === JSON.stringify(value);
      if (!sameCommand) {
        throw new ClientError(
          "CONFLICT",
          "This idempotency key was already used with a different command",
          CARD_ERROR_CODES.conflict,
        );
      }
      const latest = await store.loadCard({
        spaceId: actor.spaceId,
        messageId: command.messageId,
        cardId: command.cardId,
      });
      if (!authoritativeRecord(latest, message, command.cardId)) {
        throw new ClientError(
          "FORBIDDEN",
          "This card is a preview and cannot accept actions",
          CARD_ERROR_CODES.previewOnly,
        );
      }
      return snapshot(latest, actor, now, { replayed: true });
    };
    const replayed = await replayExisting();
    if (replayed) return replayed;
    const record = await store.loadCard({
      spaceId: actor.spaceId,
      messageId: command.messageId,
      cardId: command.cardId,
    });
    if (!authoritativeRecord(record, message, command.cardId)) {
      throw new ClientError(
        "FORBIDDEN",
        "This card is a preview and cannot accept actions",
        CARD_ERROR_CODES.previewOnly,
      );
    }
    if (command.auditRef !== record.auditRef) {
      throw new ClientError(
        "CONFLICT",
        "The card audit reference does not match",
        CARD_ERROR_CODES.conflict,
      );
    }
    if (
      command.cardVersion !== record.cardVersion ||
      command.idempotencyKey !== record.idempotencyKey
    ) {
      throw new ClientError(
        "CONFLICT",
        "The card changed. Refresh before you try again.",
        CARD_ERROR_CODES.stale,
      );
    }
    if (
      Date.parse(record.card.expiresAt) <= now.getTime() ||
      ("status" in record.card && record.card.status === "expired")
    ) {
      throw new ClientError("CONFLICT", "This card has expired", CARD_ERROR_CODES.expired);
    }
    const session = await store.findSaSession({
      spaceId: actor.spaceId,
      cardId: record.cardId,
      now,
    });
    const saReady = saSessionUsable(session, record.card, actor, sa, now);
    const capabilities = cardCapabilities(record.card, {
      now: now.getTime(),
      saReady,
    });
    const route = capabilities.routes[command.action];
    if (!route) {
      const couldGrant = cardCapabilities(record.card, {
        now: now.getTime(),
        saReady: true,
      }).routes[command.action];
      if (couldGrant) {
        // A concurrent submit may have committed and released the sa lease between loadCard and findSaSession.
        const racedReplay = await replayExisting();
        if (racedReplay) return racedReplay;
        const latest = await store.loadCard({
          spaceId: actor.spaceId,
          messageId: command.messageId,
          cardId: command.cardId,
        });
        if (
          !latest ||
          latest.cardVersion !== record.cardVersion ||
          latest.idempotencyKey !== record.idempotencyKey
        ) {
          throw new ClientError(
            "CONFLICT",
            "The card changed. Refresh before you try again.",
            CARD_ERROR_CODES.stale,
          );
        }
        throw new ClientError(
          "FORBIDDEN",
          "This action requires the isolated sa lease",
          CARD_ERROR_CODES.capabilityDenied,
        );
      }
      throw new ClientError(
        "CONFLICT",
        "This action is not allowed for the current card state",
        CARD_ERROR_CODES.conflict,
      );
    }
    if (command.route !== route) {
      throw new ClientError(
        "FORBIDDEN",
        "The requested execution route is not permitted for this action",
        CARD_ERROR_CODES.capabilityDenied,
      );
    }
    const transition = applyCardIntent(
      record.card,
      { action: command.action, value: command.value },
      { now: now.getTime(), nextIdempotencyKey: newIdempotencyKey() },
    );
    if (!transition.ok) {
      if (transition.reason === "expired") {
        throw new ClientError("CONFLICT", "This card has expired", CARD_ERROR_CODES.expired);
      }
      throw new ClientError(
        "CONFLICT",
        "This action is not allowed for the current card state",
        CARD_ERROR_CODES.conflict,
      );
    }
    let effect:
      | ((claim: {
          submissionId: string;
          card: Card;
          saSession: InteractiveCardSaSessionRecord | null;
          idempotencyKey: string;
        }) => Promise<void>)
      | undefined;
    if (transition.effect) {
      const effectKind = transition.effect;
      effect = async (claim) => {
        const lease = claim.saSession;
        if (!saSessionAuthorized(lease, record.card, actor, sa)) {
          throw new ClientError(
            "FORBIDDEN",
            "This action requires the isolated sa lease",
            CARD_ERROR_CODES.capabilityDenied,
          );
        }
        const action: SaExecuteAction =
          effectKind === "map"
            ? "map"
            : effectKind === "browser_release"
              ? "browser_release"
              : effectKind === "browser_handoff"
                ? "browser_handoff"
                : "browser_approval";
        const payload =
          effectKind === "map" && record.card.cardType === "location"
            ? { url: mapDestination(record.card) }
            : {
                action: command.action,
                cardType: record.card.cardType,
                ...(typeof command.value === "string" ? { scope: command.value } : {}),
              };
        await sa.execute({
          endpoint: lease.endpoint,
          sessionId: lease.id,
          cardId: record.cardId,
          cardVersion: record.cardVersion,
          action,
          idempotencyKey: command.idempotencyKey,
          payload,
        });
      };
    }
    const lifecycle: InteractiveCardLifecycleInput[] = [
      {
        type: transition.event,
        actorUserId: actor.userId,
        cardVersion: transition.card.cardVersion,
        detail: transition.detail,
      },
    ];
    const outcome = await store.submit({
      actor,
      messageId: command.messageId,
      cardId: command.cardId,
      expectedVersion: command.cardVersion,
      expectedIdempotencyKey: command.idempotencyKey,
      auditRef: command.auditRef,
      idempotencyKey: command.idempotencyKey,
      action: command.action,
      value,
      route,
      nextCard: transition.card,
      lifecycle,
      releaseSaSessions: transition.effect === "browser_release",
      effect,
      now,
      newId,
    });
    if (outcome.kind === "stale") {
      throw new ClientError(
        "CONFLICT",
        "The card changed. Refresh before you try again.",
        CARD_ERROR_CODES.stale,
      );
    }
    if (outcome.kind === "conflict") {
      throw new ClientError(
        "CONFLICT",
        "The card changed. Refresh before you try again.",
        CARD_ERROR_CODES.conflict,
      );
    }
    if (outcome.kind === "preview") {
      throw new ClientError(
        "FORBIDDEN",
        "This card is a preview and cannot accept actions",
        CARD_ERROR_CODES.previewOnly,
      );
    }
    return snapshot(outcome.record, actor, now, {
      events: outcome.events,
      replayed: outcome.kind === "replay",
    });
  }

  /** Server-side issuance. Text-extracted cards stay previews until this creates the row. */
  async function issue({
    actor,
    input,
  }: {
    actor: InteractiveCardActor;
    input: { messageId: string; card: unknown; ownerUserId?: string };
  }): Promise<InteractiveCardRecord> {
    const now = nowDate();
    const card = cardSchema.parse(input.card);
    const message = await store.loadMessageForActor(actor, input.messageId);
    const needsSa =
      card.cardType === "browser_session" ||
      card.cardType === "location" ||
      (card.cardType === "approval" && card.operation === "browser");
    const isolatedHolder =
      card.cardType === "browser_session" ||
      (card.cardType === "approval" && card.operation === "browser");
    const session =
      needsSa && sa.endpoint
        ? {
            spaceId: actor.spaceId,
            cardId: card.cardId,
            holderUserId: isolatedHolder ? (input.ownerUserId ?? actor.userId) : null,
            holderLabel:
              card.cardType === "browser_session"
                ? card.leaseOwner
                : isolatedHolder
                  ? "Owner"
                  : "Shared",
            endpoint: sa.endpoint,
            expiresAt: new Date(card.expiresAt),
            releasedAt: null,
          }
        : null;
    return store.issue({
      record: {
        cardId: card.cardId,
        spaceId: actor.spaceId,
        threadId: message.threadId,
        messageId: message.messageId,
        card,
        cardVersion: card.cardVersion,
        idempotencyKey: card.idempotencyKey,
        auditRef: card.auditRef,
        serverIssued: true,
      },
      lifecycle: {
        type: "card.issued",
        actorUserId: actor.userId,
        cardVersion: card.cardVersion,
        detail: {
          cardType: card.cardType,
          ...(input.ownerUserId ? { ownerUserId: input.ownerUserId } : {}),
        },
      },
      saSession: session,
      newId,
      now,
    });
  }

  return { read, submit, issue };
}
