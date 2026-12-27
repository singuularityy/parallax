import type { Action, Card, CardLifecycleEventType, CardRoute } from "@rakazo/contracts";
import { CARD_ERROR_CODES, cardLifecycleEventTypeSchema, cardSchema } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { canViewBot } from "../bots/bot-access.js";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { JsonObject, readJsonColumn } from "../database/json-column.js";
import { isUniqueViolation } from "../database/prisma-errors.js";
import { IsolationError } from "../database/scope.js";
import { withTransactionRetry } from "../database/transaction-retry.js";

const EVENT_LIMIT = 50;

export type InteractiveCardActor = { userId: string; spaceId: string };

export type InteractiveCardMessage = {
  messageId: string;
  threadId: string;
  spaceId: string;
  blocks: unknown;
  botId: string | null;
  groupId: string | null;
  helperBotId: string | null;
  memberUserId: string | null;
};

export type InteractiveCardRecord = {
  cardId: string;
  spaceId: string;
  threadId: string;
  messageId: string;
  card: Card;
  cardVersion: number;
  idempotencyKey: string;
  auditRef: string;
  serverIssued: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type InteractiveCardSubmissionRecord = {
  id: string;
  spaceId: string;
  cardId: string;
  messageId: string;
  actorUserId: string;
  idempotencyKey: string;
  cardVersion: number;
  auditRef: string;
  action: Action;
  value: string | string[] | null;
  route: CardRoute;
  resultCard: Card;
  resultVersion: number;
  createdAt: Date;
};

export type InteractiveCardLifecycleRecord = {
  id: string;
  spaceId: string;
  cardId: string;
  messageId: string;
  type: CardLifecycleEventType;
  actorUserId: string | null;
  cardVersion: number;
  detail: Record<string, unknown>;
  createdAt: Date;
};

export type InteractiveCardSaSessionRecord = {
  id: string;
  spaceId: string;
  cardId: string;
  holderUserId: string | null;
  holderLabel: string;
  endpoint: string;
  expiresAt: Date;
  releasedAt: Date | null;
  createdAt: Date;
};

export type InteractiveCardLifecycleInput = {
  type: CardLifecycleEventType;
  actorUserId: string | null;
  cardVersion: number;
  detail: Record<string, unknown>;
};

export type InteractiveCardIssueInput = {
  record: Omit<InteractiveCardRecord, "createdAt" | "updatedAt">;
  lifecycle: InteractiveCardLifecycleInput;
  saSession?: Omit<InteractiveCardSaSessionRecord, "id" | "createdAt"> | null;
  newId: () => string;
  now: Date;
};

export type InteractiveCardSubmitInput = {
  actor: InteractiveCardActor;
  messageId: string;
  cardId: string;
  expectedVersion: number;
  expectedIdempotencyKey: string;
  auditRef: string;
  idempotencyKey: string;
  action: Action;
  value: string | string[] | null;
  route: CardRoute;
  nextCard: Card;
  lifecycle: InteractiveCardLifecycleInput[];
  releaseSaSessions: boolean;
  effect?: (claim: {
    submissionId: string;
    card: Card;
    saSession: InteractiveCardSaSessionRecord | null;
    idempotencyKey: string;
  }) => Promise<void>;
  now: Date;
  newId: () => string;
};

export type InteractiveCardExpireInput = {
  actor: InteractiveCardActor;
  messageId: string;
  cardId: string;
  expectedVersion: number;
  expectedIdempotencyKey: string;
  nextCard: Card;
  lifecycle: InteractiveCardLifecycleInput;
  now: Date;
  newId: () => string;
};

export type InteractiveCardSubmitOutcome =
  | {
      kind: "applied";
      record: InteractiveCardRecord;
      events: InteractiveCardLifecycleRecord[];
      replayed: false;
    }
  | {
      kind: "replay";
      record: InteractiveCardRecord;
      events: InteractiveCardLifecycleRecord[];
      replayed: true;
    }
  | { kind: "stale"; record: InteractiveCardRecord | null }
  | { kind: "conflict"; record: InteractiveCardRecord | null }
  | { kind: "preview" };

export interface InteractiveCardStore {
  loadMessageForActor(
    actor: InteractiveCardActor,
    messageId: string,
  ): Promise<InteractiveCardMessage>;
  loadCard(input: {
    spaceId: string;
    messageId: string;
    cardId: string;
  }): Promise<InteractiveCardRecord | null>;
  loadSubmission(input: {
    spaceId: string;
    actorUserId: string;
    cardId: string;
    idempotencyKey: string;
  }): Promise<InteractiveCardSubmissionRecord | null>;
  loadEvents(input: {
    spaceId: string;
    cardId: string;
    limit: number;
  }): Promise<InteractiveCardLifecycleRecord[]>;
  findSaSession(input: {
    spaceId: string;
    cardId: string;
    now: Date;
  }): Promise<InteractiveCardSaSessionRecord | null>;
  issue(input: InteractiveCardIssueInput): Promise<InteractiveCardRecord>;
  submit(input: InteractiveCardSubmitInput): Promise<InteractiveCardSubmitOutcome>;
  expire(input: InteractiveCardExpireInput): Promise<InteractiveCardSubmitOutcome>;
}

class CardStaleRollback extends Error {}

type CardRow = {
  id: string;
  spaceId: string;
  threadId: string;
  messageId: string;
  card: unknown;
  cardVersion: number;
  idempotencyKey: string;
  auditRef: string;
  serverIssued: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type SubmissionRow = {
  id: string;
  spaceId: string;
  cardId: string;
  messageId: string;
  actorUserId: string;
  idempotencyKey: string;
  cardVersion: number;
  auditRef: string;
  action: string;
  intentValue: unknown;
  route: string;
  resultCard: unknown;
  resultVersion: number;
  createdAt: Date;
};

type EventRow = {
  id: string;
  spaceId: string;
  cardId: string;
  messageId: string;
  type: string;
  actorUserId: string | null;
  cardVersion: number;
  eventDetail: unknown;
  createdAt: Date;
};

type SaSessionRow = {
  id: string;
  spaceId: string;
  cardId: string;
  holderUserId: string | null;
  holderLabel: string;
  endpoint: string;
  expiresAt: Date;
  releasedAt: Date | null;
  createdAt: Date;
};

type CardDb = Pick<
  PrismaClient,
  "interactiveCard" | "interactiveCardSubmission" | "interactiveCardEvent"
> &
  Partial<Pick<PrismaClient, "interactiveCardSaSession">>;

function toJsonInput(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function parseStoredCard(value: unknown): Card | null {
  return cardSchema.safeParse(value).data ?? null;
}

function parseSubmissionValue(value: unknown): string | string[] | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string"))
    return [...value] as string[];
  return null;
}

function toRecord(row: CardRow): InteractiveCardRecord | null {
  const card = parseStoredCard(row.card);
  if (!card) return null;
  return {
    cardId: row.id,
    spaceId: row.spaceId,
    threadId: row.threadId,
    messageId: row.messageId,
    card,
    cardVersion: row.cardVersion,
    idempotencyKey: row.idempotencyKey,
    auditRef: row.auditRef,
    serverIssued: row.serverIssued,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSubmission(row: SubmissionRow): InteractiveCardSubmissionRecord {
  const resultCard = parseStoredCard(row.resultCard);
  if (!resultCard) throw new Error("Stored interactive card submission is invalid");
  return {
    id: row.id,
    spaceId: row.spaceId,
    cardId: row.cardId,
    messageId: row.messageId,
    actorUserId: row.actorUserId,
    idempotencyKey: row.idempotencyKey,
    cardVersion: row.cardVersion,
    auditRef: row.auditRef,
    action: row.action as Action,
    value: parseSubmissionValue(row.intentValue),
    route: row.route as CardRoute,
    resultCard,
    resultVersion: row.resultVersion,
    createdAt: row.createdAt,
  };
}

function toLifecycle(row: EventRow): InteractiveCardLifecycleRecord {
  const type = cardLifecycleEventTypeSchema.safeParse(row.type);
  if (!type.success) throw new Error("Stored interactive card event type is invalid");
  return {
    id: row.id,
    spaceId: row.spaceId,
    cardId: row.cardId,
    messageId: row.messageId,
    type: type.data,
    actorUserId: row.actorUserId,
    cardVersion: row.cardVersion,
    detail: readJsonColumn(
      JsonObject,
      row.eventDetail,
      { table: "interactive_card_events", column: "eventDetail", id: row.id },
      { fallback: {} },
    ),
    createdAt: row.createdAt,
  };
}

function toSaSession(row: SaSessionRow): InteractiveCardSaSessionRecord {
  return {
    id: row.id,
    spaceId: row.spaceId,
    cardId: row.cardId,
    holderUserId: row.holderUserId,
    holderLabel: row.holderLabel,
    endpoint: row.endpoint,
    expiresAt: row.expiresAt,
    releasedAt: row.releasedAt,
    createdAt: row.createdAt,
  };
}

function blocksReadableBy(blocks: unknown, viewerId: string) {
  if (!Array.isArray(blocks)) return true;
  return !blocks.some((block) => {
    if (!block || typeof block !== "object") return false;
    const entry = block as { kind?: unknown; requestedByUserId?: unknown };
    return (
      entry.kind === "app_connect" &&
      typeof entry.requestedByUserId === "string" &&
      entry.requestedByUserId !== viewerId
    );
  });
}

function matchesSubmission(
  existing: InteractiveCardSubmissionRecord,
  input: InteractiveCardSubmitInput,
) {
  return (
    existing.messageId === input.messageId &&
    existing.auditRef === input.auditRef &&
    existing.action === input.action &&
    existing.route === input.route &&
    existing.cardVersion === input.expectedVersion &&
    existing.idempotencyKey === input.idempotencyKey &&
    JSON.stringify(existing.value) === JSON.stringify(input.value)
  );
}

async function loadMessageForActorIn(
  prisma: PrismaClient,
  actor: InteractiveCardActor,
  messageId: string,
): Promise<InteractiveCardMessage> {
  const member = await prisma.spaceMember.findFirst({
    where: { spaceId: actor.spaceId, userId: actor.userId },
    select: { userId: true },
  });
  if (!member) throw new IsolationError("Card not found");
  const message = await prisma.message.findFirst({
    where: { id: messageId, thread: { spaceId: actor.spaceId } },
    select: {
      id: true,
      threadId: true,
      blocks: true,
      thread: {
        select: {
          spaceId: true,
          botId: true,
          groupId: true,
          helperBotId: true,
          memberUserId: true,
        },
      },
    },
  });
  if (!message) throw new IsolationError("Card not found");
  const thread = message.thread;
  if (thread.memberUserId && thread.memberUserId !== actor.userId)
    throw new IsolationError("Card not found");
  if (!blocksReadableBy(message.blocks, actor.userId)) throw new IsolationError("Card not found");
  if (thread.botId && !(await canViewBot(prisma, actor, thread.botId)))
    throw new IsolationError("Card not found");
  if (thread.helperBotId && !(await canViewBot(prisma, actor, thread.helperBotId)))
    throw new IsolationError("Card not found");
  if (thread.groupId) {
    const group = await prisma.chatGroup.findFirst({
      where: { id: thread.groupId, spaceId: actor.spaceId, archivedAt: null },
      select: { id: true },
    });
    if (!group) throw new IsolationError("Card not found");
  }
  return {
    messageId: message.id,
    threadId: message.threadId,
    spaceId: thread.spaceId,
    blocks: message.blocks,
    botId: thread.botId,
    groupId: thread.groupId,
    helperBotId: thread.helperBotId,
    memberUserId: thread.memberUserId,
  };
}

async function loadCardIn(
  db: Pick<PrismaClient, "interactiveCard">,
  input: { spaceId: string; messageId: string; cardId: string },
): Promise<InteractiveCardRecord | null> {
  const row = await db.interactiveCard.findFirst({
    where: { id: input.cardId, spaceId: input.spaceId, messageId: input.messageId },
  });
  return row ? toRecord(row) : null;
}

async function loadSubmissionIn(
  db: Pick<PrismaClient, "interactiveCardSubmission">,
  input: { spaceId: string; actorUserId: string; cardId: string; idempotencyKey: string },
): Promise<InteractiveCardSubmissionRecord | null> {
  const row = await db.interactiveCardSubmission.findUnique({
    where: {
      spaceId_actorUserId_cardId_idempotencyKey: {
        spaceId: input.spaceId,
        actorUserId: input.actorUserId,
        cardId: input.cardId,
        idempotencyKey: input.idempotencyKey,
      },
    },
  });
  return row ? toSubmission(row) : null;
}

async function loadEventsIn(
  db: Pick<PrismaClient, "interactiveCardEvent">,
  input: { spaceId: string; cardId: string; limit: number },
): Promise<InteractiveCardLifecycleRecord[]> {
  const rows = await db.interactiveCardEvent.findMany({
    where: { spaceId: input.spaceId, cardId: input.cardId },
    orderBy: [{ cardVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: input.limit,
  });
  return rows.reverse().map(toLifecycle);
}

async function findSaSessionIn(
  db: Pick<PrismaClient, "interactiveCardSaSession">,
  input: { spaceId: string; cardId: string; now: Date },
): Promise<InteractiveCardSaSessionRecord | null> {
  const row = await db.interactiveCardSaSession.findFirst({
    where: {
      spaceId: input.spaceId,
      cardId: input.cardId,
      releasedAt: null,
      expiresAt: { gt: input.now },
    },
    orderBy: { createdAt: "desc" },
  });
  return row ? toSaSession(row) : null;
}

async function issueWithPrisma(
  prisma: PrismaClient,
  input: InteractiveCardIssueInput,
): Promise<InteractiveCardRecord> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.interactiveCard.create({
        data: {
          id: input.record.cardId,
          spaceId: input.record.spaceId,
          threadId: input.record.threadId,
          messageId: input.record.messageId,
          cardType: input.record.card.cardType,
          card: toJsonInput(input.record.card),
          cardVersion: input.record.cardVersion,
          idempotencyKey: input.record.idempotencyKey,
          auditRef: input.record.auditRef,
          serverIssued: input.record.serverIssued,
          createdAt: input.now,
          updatedAt: input.now,
        },
      });
      await tx.interactiveCardEvent.create({
        data: {
          id: input.newId(),
          spaceId: input.record.spaceId,
          cardId: input.record.cardId,
          messageId: input.record.messageId,
          type: input.lifecycle.type,
          actorUserId: input.lifecycle.actorUserId,
          cardVersion: input.lifecycle.cardVersion,
          eventDetail: input.lifecycle.detail as Prisma.InputJsonValue,
          createdAt: input.now,
        },
      });
      if (input.saSession) {
        await tx.interactiveCardSaSession.create({
          data: {
            id: input.newId(),
            spaceId: input.saSession.spaceId,
            cardId: input.saSession.cardId,
            holderUserId: input.saSession.holderUserId,
            holderLabel: input.saSession.holderLabel,
            endpoint: input.saSession.endpoint,
            expiresAt: input.saSession.expiresAt,
            releasedAt: input.saSession.releasedAt,
            createdAt: input.now,
          },
        });
      }
      const row = await tx.interactiveCard.findUniqueOrThrow({
        where: { id: input.record.cardId },
      });
      const record = toRecord(row);
      if (!record) throw new Error("Stored interactive card is invalid");
      return record;
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await loadCardIn(prisma, {
      spaceId: input.record.spaceId,
      messageId: input.record.messageId,
      cardId: input.record.cardId,
    });
    if (
      existing &&
      existing.messageId === input.record.messageId &&
      existing.spaceId === input.record.spaceId &&
      existing.cardVersion === input.record.cardVersion &&
      existing.idempotencyKey === input.record.idempotencyKey &&
      JSON.stringify(existing.card) === JSON.stringify(input.record.card)
    )
      return existing;
    throw new ClientError(
      "CONFLICT",
      "A card with this ID already exists",
      CARD_ERROR_CODES.conflict,
    );
  }
}

async function submitWithPrisma(
  prisma: PrismaClient,
  input: InteractiveCardSubmitInput,
): Promise<InteractiveCardSubmitOutcome> {
  const replayOrConflict = async (
    db: CardDb,
    existing: InteractiveCardSubmissionRecord,
  ): Promise<InteractiveCardSubmitOutcome> => {
    const record = await loadCardIn(db, {
      spaceId: input.actor.spaceId,
      messageId: input.messageId,
      cardId: input.cardId,
    });
    if (!record?.serverIssued) return { kind: "preview" };
    if (!matchesSubmission(existing, input)) return { kind: "conflict", record };
    const events = await loadEventsIn(db, {
      spaceId: input.actor.spaceId,
      cardId: input.cardId,
      limit: EVENT_LIMIT,
    });
    return { kind: "replay", record, events, replayed: true };
  };
  try {
    return await withTransactionRetry(() =>
      prisma.$transaction(async (tx) => {
        const existing = await loadSubmissionIn(tx, {
          spaceId: input.actor.spaceId,
          actorUserId: input.actor.userId,
          cardId: input.cardId,
          idempotencyKey: input.idempotencyKey,
        });
        if (existing) return replayOrConflict(tx, existing);
        const record = await loadCardIn(tx, {
          spaceId: input.actor.spaceId,
          messageId: input.messageId,
          cardId: input.cardId,
        });
        if (!record?.serverIssued) return { kind: "preview" } as const;
        if (
          record.cardVersion !== input.expectedVersion ||
          record.idempotencyKey !== input.expectedIdempotencyKey
        )
          return { kind: "stale", record } as const;
        if (record.auditRef !== input.auditRef || record.card.cardId !== input.cardId)
          return { kind: "conflict", record } as const;
        const saSession =
          input.route === "sa"
            ? await findSaSessionIn(tx, {
                spaceId: input.actor.spaceId,
                cardId: input.cardId,
                now: input.now,
              })
            : null;
        const submissionId = input.newId();
        await tx.interactiveCardSubmission.create({
          data: {
            id: submissionId,
            spaceId: input.actor.spaceId,
            cardId: input.cardId,
            messageId: input.messageId,
            actorUserId: input.actor.userId,
            idempotencyKey: input.idempotencyKey,
            cardVersion: input.expectedVersion,
            auditRef: input.auditRef,
            action: input.action,
            intentValue: input.value === null ? Prisma.JsonNull : toJsonInput(input.value),
            route: input.route,
            resultCard: toJsonInput(input.nextCard),
            resultVersion: input.nextCard.cardVersion,
            createdAt: input.now,
          },
        });
        const updated = await tx.interactiveCard.updateMany({
          where: {
            id: input.cardId,
            spaceId: input.actor.spaceId,
            messageId: input.messageId,
            cardVersion: input.expectedVersion,
            idempotencyKey: input.expectedIdempotencyKey,
            auditRef: input.auditRef,
          },
          data: {
            card: toJsonInput(input.nextCard),
            cardType: input.nextCard.cardType,
            cardVersion: input.nextCard.cardVersion,
            idempotencyKey: input.nextCard.idempotencyKey,
            auditRef: input.nextCard.auditRef,
          },
        });
        if (updated.count !== 1) throw new CardStaleRollback();
        if (input.releaseSaSessions) {
          await tx.interactiveCardSaSession.updateMany({
            where: { spaceId: input.actor.spaceId, cardId: input.cardId, releasedAt: null },
            data: { releasedAt: input.now },
          });
        }
        await input.effect?.({
          submissionId,
          card: input.nextCard,
          saSession,
          idempotencyKey: input.idempotencyKey,
        });
        if (input.lifecycle.length) {
          await tx.interactiveCardEvent.createMany({
            data: input.lifecycle.map((event) => ({
              id: input.newId(),
              spaceId: input.actor.spaceId,
              cardId: input.cardId,
              messageId: input.messageId,
              type: event.type,
              actorUserId: event.actorUserId,
              cardVersion: event.cardVersion,
              eventDetail: event.detail as Prisma.InputJsonValue,
              createdAt: input.now,
            })),
          });
        }
        const nextRecord = await loadCardIn(tx, {
          spaceId: input.actor.spaceId,
          messageId: input.messageId,
          cardId: input.cardId,
        });
        if (!nextRecord) throw new Error("Interactive card disappeared");
        const events = await loadEventsIn(tx, {
          spaceId: input.actor.spaceId,
          cardId: input.cardId,
          limit: EVENT_LIMIT,
        });
        return { kind: "applied", record: nextRecord, events, replayed: false } as const;
      }),
    );
  } catch (error) {
    if (error instanceof CardStaleRollback) {
      return {
        kind: "stale",
        record: await loadCardIn(prisma, {
          spaceId: input.actor.spaceId,
          messageId: input.messageId,
          cardId: input.cardId,
        }),
      };
    }
    if (isUniqueViolation(error)) {
      const existing = await loadSubmissionIn(prisma, {
        spaceId: input.actor.spaceId,
        actorUserId: input.actor.userId,
        cardId: input.cardId,
        idempotencyKey: input.idempotencyKey,
      });
      const record = await loadCardIn(prisma, {
        spaceId: input.actor.spaceId,
        messageId: input.messageId,
        cardId: input.cardId,
      });
      if (!record?.serverIssued) return { kind: "preview" };
      if (!existing || !matchesSubmission(existing, input)) return { kind: "conflict", record };
      return {
        kind: "replay",
        record,
        events: await loadEventsIn(prisma, {
          spaceId: input.actor.spaceId,
          cardId: input.cardId,
          limit: EVENT_LIMIT,
        }),
        replayed: true,
      };
    }
    throw error;
  }
}

async function expireWithPrisma(
  prisma: PrismaClient,
  input: InteractiveCardExpireInput,
): Promise<InteractiveCardSubmitOutcome> {
  try {
    return await withTransactionRetry(() =>
      prisma.$transaction(async (tx) => {
        const record = await loadCardIn(tx, {
          spaceId: input.actor.spaceId,
          messageId: input.messageId,
          cardId: input.cardId,
        });
        if (!record?.serverIssued) return { kind: "stale", record } as const;
        if (
          record.cardVersion !== input.expectedVersion ||
          record.idempotencyKey !== input.expectedIdempotencyKey
        )
          return { kind: "stale", record } as const;
        const updated = await tx.interactiveCard.updateMany({
          where: {
            id: input.cardId,
            spaceId: input.actor.spaceId,
            messageId: input.messageId,
            cardVersion: input.expectedVersion,
            idempotencyKey: input.expectedIdempotencyKey,
          },
          data: {
            card: toJsonInput(input.nextCard),
            cardType: input.nextCard.cardType,
            cardVersion: input.nextCard.cardVersion,
            idempotencyKey: input.nextCard.idempotencyKey,
            auditRef: input.nextCard.auditRef,
          },
        });
        if (updated.count !== 1) throw new CardStaleRollback();
        await tx.interactiveCardSaSession.updateMany({
          where: { spaceId: input.actor.spaceId, cardId: input.cardId, releasedAt: null },
          data: { releasedAt: input.now },
        });
        await tx.interactiveCardEvent.create({
          data: {
            id: input.newId(),
            spaceId: input.actor.spaceId,
            cardId: input.cardId,
            messageId: input.messageId,
            type: input.lifecycle.type,
            actorUserId: input.lifecycle.actorUserId,
            cardVersion: input.lifecycle.cardVersion,
            eventDetail: input.lifecycle.detail as Prisma.InputJsonValue,
            createdAt: input.now,
          },
        });
        const nextRecord = await loadCardIn(tx, {
          spaceId: input.actor.spaceId,
          messageId: input.messageId,
          cardId: input.cardId,
        });
        if (!nextRecord) throw new Error("Interactive card disappeared");
        return {
          kind: "applied",
          record: nextRecord,
          events: await loadEventsIn(tx, {
            spaceId: input.actor.spaceId,
            cardId: input.cardId,
            limit: EVENT_LIMIT,
          }),
          replayed: false,
        } as const;
      }),
    );
  } catch (error) {
    if (error instanceof CardStaleRollback) {
      return {
        kind: "stale",
        record: await loadCardIn(prisma, {
          spaceId: input.actor.spaceId,
          messageId: input.messageId,
          cardId: input.cardId,
        }),
      };
    }
    throw error;
  }
}

export function createInteractiveCardStore(prisma: PrismaClient): InteractiveCardStore {
  return {
    loadMessageForActor: (actor, messageId) => loadMessageForActorIn(prisma, actor, messageId),
    loadCard: (input) => loadCardIn(prisma, input),
    loadSubmission: (input) => loadSubmissionIn(prisma, input),
    loadEvents: (input) => loadEventsIn(prisma, input),
    findSaSession: (input) => findSaSessionIn(prisma, input),
    issue: (input) => issueWithPrisma(prisma, input),
    submit: (input) => submitWithPrisma(prisma, input),
    expire: (input) => expireWithPrisma(prisma, input),
  };
}
