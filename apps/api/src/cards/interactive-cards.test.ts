import { createHmac } from "node:crypto";
import type { Actor, Card, CardCommand, CardSnapshot } from "@rakazo/contracts";
import {
  CARD_ERROR_CODES,
  cardPreviewFences,
  cardSchema,
  isValidSaEndpoint,
  mapDestination,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type {
  InteractiveCardActor,
  InteractiveCardExpireInput,
  InteractiveCardIssueInput,
  InteractiveCardLifecycleRecord,
  InteractiveCardMessage,
  InteractiveCardRecord,
  InteractiveCardSaSessionRecord,
  InteractiveCardStore,
  InteractiveCardSubmissionRecord,
  InteractiveCardSubmitInput,
  InteractiveCardSubmitOutcome,
  PrismaClient,
} from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { createCardSession } from "../../../../packages/chat-ui/src/interactive-card/session.js";
import type { RouterDeps } from "../router.js";
import { appHandler, handle } from "../router-test-support.js";
import { createSaIsolation, resolvePublicSaAddresses } from "./sa-isolation.js";
import { createInteractiveCardService } from "./service.js";

const SPACE = "space-1";
const OTHER_SPACE = "space-2";
const USER = "user-1";
const OTHER_USER = "user-2";
const MESSAGE = "message-1";
const THREAD = "thread-1";
const NOW_MS = Date.parse("2026-12-27T12:00:00.000Z");
const FUTURE = new Date(NOW_MS + 60 * 60 * 1000).toISOString();
const SA_ENDPOINT = "https://sa.example.com";

const actorA: InteractiveCardActor = { userId: USER, spaceId: SPACE };
const actorB: InteractiveCardActor = { userId: OTHER_USER, spaceId: SPACE };

type AuthoritativeSnapshot = Extract<CardSnapshot, { mode: "authoritative" }>;

function base(cardId: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1 as const,
    cardId,
    cardVersion: 1,
    idempotencyKey: `${cardId}-key-1`,
    actorRole: "core" as const,
    riskLevel: "low" as const,
    expiresAt: FUTURE,
    auditRef: `${cardId}-audit`,
    fallbackText: "Fallback text",
    title: "Card title",
    ...overrides,
  };
}

function approvalCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "approval",
    status: "pending",
    impact: "Sends the weekly report",
    scope: "weekly report",
    after: "Send now",
    operation: "send",
    ...overrides,
  }) as Extract<Card, { cardType: "approval" }>;
}

function selectionCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "selection",
    status: "pending",
    mode: "multi",
    options: [
      { id: "opt-a", label: "Alpha" },
      { id: "opt-b", label: "Beta" },
    ],
    maxSelect: 2,
    delegate: true,
    ...overrides,
  }) as Extract<Card, { cardType: "selection" }>;
}

function locationCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "location",
    address: "King Fahd Road, Riyadh",
    latitude: 24.7136,
    longitude: 46.6753,
    hours: "Open 24 hours",
    ...overrides,
  }) as Extract<Card, { cardType: "location" }>;
}

function rideCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "ride",
    status: "draft",
    pickup: "King Khalid Airport",
    dropoff: "Kingdom Centre",
    fare: "SAR 42",
    eta: "6 min",
    ...overrides,
  }) as Extract<Card, { cardType: "ride" }>;
}

function handoffCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "task_handoff",
    status: "pending",
    summary: "Prepare the launch checklist",
    column: "todo",
    ...overrides,
  }) as Extract<Card, { cardType: "task_handoff" }>;
}

function browserCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "browser_session",
    status: "locked",
    domain: "example.com",
    tab: "Orders",
    leaseOwner: "Isolated browser",
    ...overrides,
  }) as Extract<Card, { cardType: "browser_session" }>;
}

function conflictCard(cardId: string, overrides: Record<string, unknown> = {}) {
  return cardSchema.parse({
    ...base(cardId),
    cardType: "conflict",
    status: "pending",
    events: [
      {
        label: "Design review",
        start: "2026-12-27T13:00:00.000Z",
        end: "2026-12-27T14:00:00.000Z",
      },
      {
        label: "Customer call",
        start: "2026-12-27T13:30:00.000Z",
        end: "2026-12-27T14:30:00.000Z",
      },
    ],
    ...overrides,
  }) as Extract<Card, { cardType: "conflict" }>;
}

function message(blocks: unknown[] = [], overrides: Partial<InteractiveCardMessage> = {}) {
  return {
    messageId: MESSAGE,
    threadId: THREAD,
    spaceId: SPACE,
    blocks,
    botId: null,
    groupId: null,
    helperBotId: null,
    memberUserId: null,
    ...overrides,
  } satisfies InteractiveCardMessage;
}

function fenceBlock(card: unknown) {
  return [
    {
      kind: "text",
      text: `Here is the card:\n\`\`\`parallax-card\n${JSON.stringify(card)}\n\`\`\`\nDone.`,
    },
  ];
}

type MemoryState = {
  memberships: Set<string>;
  messages: Map<string, InteractiveCardMessage>;
  cards: Map<string, InteractiveCardRecord>;
  submissions: Map<string, InteractiveCardSubmissionRecord>;
  events: InteractiveCardLifecycleRecord[];
  saSessions: Map<string, InteractiveCardSaSessionRecord>;
  effects: Array<{
    idempotencyKey: string;
    cardId: string;
    saSession: InteractiveCardSaSessionRecord | null;
  }>;
};

function memoryStore(
  seed: { memberships?: Array<[string, string]>; messages?: InteractiveCardMessage[] } = {},
) {
  const state: MemoryState = {
    memberships: new Set(
      (
        seed.memberships ?? [
          [SPACE, USER],
          [SPACE, OTHER_USER],
        ]
      ).map(([spaceId, userId]) => `${spaceId}:${userId}`),
    ),
    messages: new Map((seed.messages ?? [message()]).map((entry) => [entry.messageId, entry])),
    cards: new Map(),
    submissions: new Map(),
    events: [],
    saSessions: new Map(),
    effects: [],
  };
  const clone = <T>(value: T): T => structuredClone(value);
  const submissionKey = (input: {
    spaceId: string;
    actorUserId: string;
    cardId: string;
    idempotencyKey: string;
  }) => `${input.spaceId}:${input.actorUserId}:${input.cardId}:${input.idempotencyKey}`;
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = chain.then(run, run);
    chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  const eventsFor = (spaceId: string, cardId: string, limit: number) => {
    const all = state.events
      .filter((event) => event.spaceId === spaceId && event.cardId === cardId)
      .map(clone);
    return all.slice(Math.max(0, all.length - limit));
  };
  const activeSession = (spaceId: string, cardId: string, now: Date) => {
    return (
      [...state.saSessions.values()]
        .filter(
          (session) =>
            session.spaceId === spaceId &&
            session.cardId === cardId &&
            !session.releasedAt &&
            session.expiresAt.getTime() > now.getTime(),
        )
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0] ?? null
    );
  };
  const store: InteractiveCardStore = {
    async loadMessageForActor(actor, messageId) {
      if (!state.memberships.has(`${actor.spaceId}:${actor.userId}`))
        throw new IsolationError("Card not found");
      const entry = state.messages.get(messageId);
      if (!entry || entry.spaceId !== actor.spaceId) throw new IsolationError("Card not found");
      if (entry.memberUserId && entry.memberUserId !== actor.userId)
        throw new IsolationError("Card not found");
      if (
        Array.isArray(entry.blocks) &&
        entry.blocks.some((block) => {
          if (!block || typeof block !== "object") return false;
          const candidate = block as { kind?: unknown; requestedByUserId?: unknown };
          return (
            candidate.kind === "app_connect" &&
            typeof candidate.requestedByUserId === "string" &&
            candidate.requestedByUserId !== actor.userId
          );
        })
      )
        throw new IsolationError("Card not found");
      return clone(entry);
    },
    async loadCard(input) {
      const record = state.cards.get(input.cardId);
      if (!record || record.spaceId !== input.spaceId || record.messageId !== input.messageId)
        return null;
      return clone(record);
    },
    async loadSubmission(input) {
      const existing = state.submissions.get(submissionKey(input));
      return existing ? clone(existing) : null;
    },
    async loadEvents(input) {
      return eventsFor(input.spaceId, input.cardId, input.limit);
    },
    async findSaSession(input) {
      const session = activeSession(input.spaceId, input.cardId, input.now);
      return session ? clone(session) : null;
    },
    async issue(input: InteractiveCardIssueInput) {
      return serial(async () => {
        const existing = state.cards.get(input.record.cardId);
        if (existing) {
          const same =
            existing.messageId === input.record.messageId &&
            existing.spaceId === input.record.spaceId &&
            existing.cardVersion === input.record.cardVersion &&
            existing.idempotencyKey === input.record.idempotencyKey &&
            JSON.stringify(existing.card) === JSON.stringify(input.record.card);
          if (same) return clone(existing);
          throw new ClientError(
            "CONFLICT",
            "A card with this ID already exists",
            CARD_ERROR_CODES.conflict,
          );
        }
        const record: InteractiveCardRecord = {
          ...clone(input.record),
          createdAt: clone(input.now),
          updatedAt: clone(input.now),
        };
        state.cards.set(record.cardId, record);
        state.events.push({
          id: input.newId(),
          spaceId: record.spaceId,
          cardId: record.cardId,
          messageId: record.messageId,
          type: input.lifecycle.type,
          actorUserId: input.lifecycle.actorUserId,
          cardVersion: input.lifecycle.cardVersion,
          detail: clone(input.lifecycle.detail),
          createdAt: clone(input.now),
        });
        if (input.saSession) {
          const session: InteractiveCardSaSessionRecord = {
            ...clone(input.saSession),
            id: input.newId(),
            createdAt: clone(input.now),
          };
          state.saSessions.set(session.id, session);
        }
        return clone(record);
      });
    },
    async submit(input: InteractiveCardSubmitInput): Promise<InteractiveCardSubmitOutcome> {
      return serial(async () => {
        const existing = state.submissions.get(
          submissionKey({
            spaceId: input.actor.spaceId,
            actorUserId: input.actor.userId,
            cardId: input.cardId,
            idempotencyKey: input.idempotencyKey,
          }),
        );
        const record = state.cards.get(input.cardId);
        if (existing) {
          if (
            !record ||
            record.spaceId !== input.actor.spaceId ||
            record.messageId !== input.messageId ||
            !record.serverIssued
          )
            return { kind: "preview" };
          const sameCommand =
            existing.messageId === input.messageId &&
            existing.auditRef === input.auditRef &&
            existing.action === input.action &&
            existing.route === input.route &&
            existing.cardVersion === input.expectedVersion &&
            existing.idempotencyKey === input.idempotencyKey &&
            JSON.stringify(existing.value) === JSON.stringify(input.value);
          if (!sameCommand) return { kind: "conflict", record: clone(record) };
          return {
            kind: "replay",
            record: clone(record),
            events: eventsFor(input.actor.spaceId, input.cardId, 50),
            replayed: true,
          };
        }
        if (
          !record ||
          record.spaceId !== input.actor.spaceId ||
          record.messageId !== input.messageId ||
          !record.serverIssued
        )
          return { kind: "preview" };
        if (
          record.cardVersion !== input.expectedVersion ||
          record.idempotencyKey !== input.expectedIdempotencyKey
        )
          return { kind: "stale", record: clone(record) };
        if (record.auditRef !== input.auditRef || record.card.cardId !== input.cardId)
          return { kind: "conflict", record: clone(record) };
        const lease =
          input.route === "sa" ? activeSession(input.actor.spaceId, input.cardId, input.now) : null;
        const previousCard = clone(record);
        const previousSessions = new Map(state.saSessions);
        const previousEvents = state.events.length;
        const submission: InteractiveCardSubmissionRecord = {
          id: input.newId(),
          spaceId: input.actor.spaceId,
          cardId: input.cardId,
          messageId: input.messageId,
          actorUserId: input.actor.userId,
          idempotencyKey: input.idempotencyKey,
          cardVersion: input.expectedVersion,
          auditRef: input.auditRef,
          action: input.action,
          value: clone(input.value),
          route: input.route,
          resultCard: clone(input.nextCard),
          resultVersion: input.nextCard.cardVersion,
          createdAt: clone(input.now),
        };
        const key = submissionKey({
          spaceId: input.actor.spaceId,
          actorUserId: input.actor.userId,
          cardId: input.cardId,
          idempotencyKey: input.idempotencyKey,
        });
        state.submissions.set(key, submission);
        state.cards.set(input.cardId, {
          ...record,
          card: clone(input.nextCard),
          cardVersion: input.nextCard.cardVersion,
          idempotencyKey: input.nextCard.idempotencyKey,
          auditRef: input.nextCard.auditRef,
          updatedAt: clone(input.now),
        });
        if (input.releaseSaSessions) {
          for (const session of state.saSessions.values()) {
            if (
              session.spaceId === input.actor.spaceId &&
              session.cardId === input.cardId &&
              !session.releasedAt
            )
              state.saSessions.set(session.id, { ...session, releasedAt: clone(input.now) });
          }
        }
        try {
          if (input.effect) {
            await input.effect({
              submissionId: submission.id,
              card: clone(input.nextCard),
              saSession: lease ? clone(lease) : null,
              idempotencyKey: input.idempotencyKey,
            });
          }
          for (const lifecycle of input.lifecycle) {
            state.events.push({
              id: input.newId(),
              spaceId: input.actor.spaceId,
              cardId: input.cardId,
              messageId: input.messageId,
              type: lifecycle.type,
              actorUserId: lifecycle.actorUserId,
              cardVersion: lifecycle.cardVersion,
              detail: clone(lifecycle.detail),
              createdAt: clone(input.now),
            });
          }
        } catch (error) {
          state.cards.set(input.cardId, previousCard);
          state.submissions.delete(key);
          state.saSessions = new Map(previousSessions);
          state.events.length = previousEvents;
          throw error;
        }
        state.effects.push({
          idempotencyKey: input.idempotencyKey,
          cardId: input.cardId,
          saSession: lease ? clone(lease) : null,
        });
        const updated = state.cards.get(input.cardId);
        if (!updated) throw new Error("card disappeared");
        return {
          kind: "applied",
          record: clone(updated),
          events: eventsFor(input.actor.spaceId, input.cardId, 50),
          replayed: false,
        };
      });
    },
    async expire(input: InteractiveCardExpireInput): Promise<InteractiveCardSubmitOutcome> {
      return serial(async () => {
        const record = state.cards.get(input.cardId);
        if (
          !record?.serverIssued ||
          record.spaceId !== input.actor.spaceId ||
          record.messageId !== input.messageId
        )
          return { kind: "stale", record: record ? clone(record) : null };
        if (
          record.cardVersion !== input.expectedVersion ||
          record.idempotencyKey !== input.expectedIdempotencyKey
        )
          return { kind: "stale", record: clone(record) };
        state.cards.set(input.cardId, {
          ...record,
          card: clone(input.nextCard),
          cardVersion: input.nextCard.cardVersion,
          idempotencyKey: input.nextCard.idempotencyKey,
          auditRef: input.nextCard.auditRef,
          updatedAt: clone(input.now),
        });
        for (const session of state.saSessions.values()) {
          if (
            session.spaceId === input.actor.spaceId &&
            session.cardId === input.cardId &&
            !session.releasedAt
          )
            state.saSessions.set(session.id, { ...session, releasedAt: clone(input.now) });
        }
        state.events.push({
          id: input.newId(),
          spaceId: input.actor.spaceId,
          cardId: input.cardId,
          messageId: input.messageId,
          type: input.lifecycle.type,
          actorUserId: input.lifecycle.actorUserId,
          cardVersion: input.lifecycle.cardVersion,
          detail: clone(input.lifecycle.detail),
          createdAt: clone(input.now),
        });
        const updated = state.cards.get(input.cardId);
        if (!updated) throw new Error("card disappeared");
        return {
          kind: "applied",
          record: clone(updated),
          events: eventsFor(input.actor.spaceId, input.cardId, 50),
          replayed: false,
        };
      });
    },
  };
  return { store, state };
}

function saFetchSpy(status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response("{}", { status });
  }) as typeof fetch;
  return { calls, fetch: fetchImpl };
}

type SetupOptions = {
  blocks?: unknown[];
  endpoint?: string | null;
  now?: () => Date;
  memberships?: Array<[string, string]>;
  messages?: InteractiveCardMessage[];
};

function setup(options: SetupOptions = {}) {
  const memory = memoryStore({
    memberships: options.memberships,
    messages: options.messages ?? [message(options.blocks ?? [])],
  });
  const spy = saFetchSpy();
  const service = createInteractiveCardService({
    store: memory.store,
    sa: createSaIsolation({
      endpoint: options.endpoint === undefined ? SA_ENDPOINT : options.endpoint,
      fetch: spy.fetch,
      secret: "test-secret",
    }),
    now: options.now ?? (() => new Date(NOW_MS)),
  });
  return { ...memory, service, sa: spy };
}

async function issue(
  service: ReturnType<typeof createInteractiveCardService>,
  card: Card,
  actor: InteractiveCardActor = actorA,
  messageId = MESSAGE,
  ownerUserId?: string,
) {
  return service.issue({
    actor,
    input: { messageId, card, ...(ownerUserId ? { ownerUserId } : {}) },
  });
}

function expectAuthoritative(snapshot: CardSnapshot): AuthoritativeSnapshot {
  expect(snapshot.mode).toBe("authoritative");
  if (snapshot.mode !== "authoritative") throw new Error("expected authoritative snapshot");
  return snapshot;
}

function commandFor(
  snapshot: AuthoritativeSnapshot,
  action: CardCommand["action"],
  route?: CardCommand["route"],
  extra: Partial<CardCommand> = {},
): CardCommand {
  return {
    messageId: snapshot.messageId,
    cardId: snapshot.cardId,
    cardVersion: snapshot.cardVersion,
    idempotencyKey: snapshot.idempotencyKey,
    auditRef: snapshot.auditRef,
    action,
    route: route ?? snapshot.routes[action] ?? "app",
    ...extra,
  };
}

function commandFromCard(
  card: Card,
  action: CardCommand["action"],
  route: CardCommand["route"],
  extra: Partial<CardCommand> = {},
): CardCommand {
  return {
    messageId: MESSAGE,
    cardId: card.cardId,
    cardVersion: card.cardVersion,
    idempotencyKey: card.idempotencyKey,
    auditRef: card.auditRef,
    action,
    route,
    ...extra,
  };
}

describe("interactive card contract helpers", () => {
  it("accepts only public HTTPS endpoints for the isolated sa route", () => {
    expect(isValidSaEndpoint("https://sa.example.com")).toBe("https://sa.example.com");
    expect(isValidSaEndpoint("https://sa.example.com/")).toBe("https://sa.example.com");
    for (const endpoint of [
      undefined,
      null,
      "",
      "http://sa.example.com",
      "https://localhost",
      "https://127.0.0.1",
      "https://127.1",
      "https://0x7f000001",
      "https://2130706433",
      "https://[::1]",
      "https://0.0.0.0",
      "https://10.0.0.5",
      "https://192.168.1.10",
      "https://172.16.0.3",
      "https://100.64.1.1",
      "https://224.0.0.1",
      "https://[fe80::1]",
      "https://[fd00::1]",
      "https://browser.internal",
      "https://metadata.google.internal",
      "https://sa.example.com.",
      "https://sa.example.com/path",
      "https://user:pass@sa.example.com",
      "https://169.254.169.254",
    ]) {
      expect(isValidSaEndpoint(endpoint)).toBeNull();
    }
  });

  it("rejects private or mixed public/private DNS answers for the isolated sa route", async () => {
    const documentationAddress = [{ address: "203.0.113.1", family: 4 }];
    await expect(
      resolvePublicSaAddresses("sa.example.com", async () => documentationAddress),
    ).rejects.toThrow(/public addresses/);
    await expect(
      resolvePublicSaAddresses("sa.example.com", async () => [
        { address: "8.8.8.8", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ]),
    ).rejects.toThrow(/public addresses/);
    await expect(resolvePublicSaAddresses("sa.example.com", async () => [])).rejects.toThrow(
      /public addresses/,
    );
    await expect(
      resolvePublicSaAddresses("sa.example.com", async () => [{ address: "8.8.8.8", family: 4 }]),
    ).resolves.toEqual([{ address: "8.8.8.8", family: 4 }]);
  });

  it("scans both fence styles and never turns invalid text into an actionable card", () => {
    const valid = approvalCard("fence-card");
    const tilde = {
      kind: "text",
      text: `~~~parallax-card\n${JSON.stringify(valid)}\n~~~`,
    };
    const invalid = {
      kind: "text",
      text: `\`\`\`parallax-card\n${JSON.stringify({
        ...valid,
        cardId: "fence-invalid",
        schemaVersion: 2,
      })}\n\`\`\``,
    };
    const fences = cardPreviewFences([tilde, invalid]);
    expect(fences).toHaveLength(2);
    expect(fences[0]?.card?.cardId).toBe("fence-card");
    expect(fences[1]?.card).toBeNull();
    expect(fences[1]?.cardId).toBe("fence-invalid");
    expect(fences[1]?.fallbackText).toBe("Fallback text");
  });
});

describe("interactive cards service", () => {
  it("reads authoritative state with version, permissions, expiry and audit ref", async () => {
    const { service, state, sa } = setup();
    await issue(service, approvalCard("approval-read"));
    const snapshot = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "approval-read" } }),
    );
    expect(snapshot.authoritative).toBe(true);
    expect(snapshot.serverIssued).toBe(true);
    expect(snapshot.cardVersion).toBe(1);
    expect(snapshot.idempotencyKey).toBe("approval-read-key-1");
    expect(snapshot.expiresAt).toBe(FUTURE);
    expect(snapshot.auditRef).toBe("approval-read-audit");
    expect(snapshot.card.cardType).toBe("approval");
    expect(snapshot.routes).toEqual({ approve: "app", reject: "app", edit: "app" });
    expect(snapshot.permissions).toEqual({
      submit: true,
      actions: ["approve", "reject", "edit"],
    });
    expect(snapshot.capabilities).toEqual([
      { action: "approve", route: "app", requiresConfirmation: true },
      { action: "reject", route: "app", requiresConfirmation: false },
      { action: "edit", route: "app", requiresConfirmation: false },
    ]);
    expect(snapshot.events.map((event) => event.type)).toEqual(["card.issued"]);
    expect(snapshot.events[0]?.actorUserId).toBe(USER);

    const second = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "approval-read" } }),
    );
    expect(second.cardVersion).toBe(1);
    expect(state.events).toHaveLength(1);
    expect(sa.calls).toHaveLength(0);
  });

  it("rejects non-members and messages hidden from the actor", async () => {
    const hiddenMember = setup({
      messages: [message([], { memberUserId: OTHER_USER })],
    });
    await issue(hiddenMember.service, approvalCard("approval-hidden"), actorB);
    await expect(
      hiddenMember.service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-hidden" },
      }),
    ).rejects.toBeInstanceOf(IsolationError);
    await expect(
      hiddenMember.service.submit({
        actor: actorA,
        input: commandFromCard(approvalCard("approval-hidden"), "approve", "app"),
      }),
    ).rejects.toBeInstanceOf(IsolationError);

    const hiddenBlock = setup({
      blocks: [{ kind: "app_connect", requestedByUserId: OTHER_USER }],
    });
    await issue(hiddenBlock.service, approvalCard("approval-block"), actorB);
    await expect(
      hiddenBlock.service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-block" },
      }),
    ).rejects.toBeInstanceOf(IsolationError);

    const foreignSpace = setup({ memberships: [[OTHER_SPACE, USER]] });
    await expect(
      foreignSpace.service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-read" },
      }),
    ).rejects.toBeInstanceOf(IsolationError);

    const { service } = setup();
    await issue(service, approvalCard("approval-member"));
    await expect(
      service.submit({
        actor: { userId: OTHER_USER, spaceId: OTHER_SPACE },
        input: commandFromCard(approvalCard("approval-member"), "approve", "app"),
      }),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("enforces optimistic concurrency, invalid transitions and scoped idempotency", async () => {
    const { service, state } = setup();
    await issue(service, approvalCard("approval-1"));
    const initial = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "approval-1" } }),
    );
    const approve = commandFor(initial, "approve");
    const applied = expectAuthoritative(await service.submit({ actor: actorA, input: approve }));
    expect(applied.cardVersion).toBe(2);
    expect(applied.card).toMatchObject({ cardType: "approval", status: "approved" });
    expect(applied.card.idempotencyKey).not.toBe(initial.idempotencyKey);
    expect(applied.permissions).toEqual({
      submit: false,
      actions: [],
      reason: "unavailable",
    });
    expect(applied.events.map((event) => event.type)).toEqual(["card.issued", "approval.approved"]);
    expect(state.events).toHaveLength(2);

    const replay = expectAuthoritative(await service.submit({ actor: actorA, input: approve }));
    expect(replay.replayed).toBe(true);
    expect(replay.cardVersion).toBe(2);
    expect(state.events).toHaveLength(2);

    await expect(
      service.submit({ actor: actorA, input: { ...approve, action: "reject" } }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.conflict,
      kind: "CONFLICT",
    });
    expect(state.events).toHaveLength(2);

    const stale = commandFor(applied, "approve");
    await expect(
      service.submit({ actor: actorA, input: { ...stale, cardVersion: 1 } }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.stale,
      kind: "CONFLICT",
    });
    await expect(
      service.submit({ actor: actorA, input: { ...stale, auditRef: "wrong-audit" } }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.conflict,
      kind: "CONFLICT",
    });
    await expect(
      service.submit({ actor: actorA, input: { ...stale, idempotencyKey: "wrong-key-0001" } }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.stale,
      kind: "CONFLICT",
    });
    await issue(service, approvalCard("approval-route"));
    const routeCheck = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-route" },
      }),
    );
    await expect(
      service.submit({
        actor: actorA,
        input: commandFor(routeCheck, "approve", "sa"),
      }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.capabilityDenied,
      kind: "FORBIDDEN",
    });
    expect(state.events).toHaveLength(3);

    await issue(service, approvalCard("approval-2", { idempotencyKey: "shared-key-0001" }));
    await issue(service, approvalCard("approval-3", { idempotencyKey: "shared-key-0001" }), actorB);
    const second = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "approval-2" } }),
    );
    const third = expectAuthoritative(
      await service.read({ actor: actorB, input: { messageId: MESSAGE, cardId: "approval-3" } }),
    );
    const secondApplied = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: {
          messageId: MESSAGE,
          cardId: "approval-2",
          cardVersion: 1,
          idempotencyKey: "shared-key-0001",
          auditRef: second.auditRef,
          action: "approve",
          route: "app",
        },
      }),
    );
    expect(secondApplied.cardVersion).toBe(2);
    const thirdApplied = expectAuthoritative(
      await service.submit({
        actor: actorB,
        input: {
          messageId: MESSAGE,
          cardId: "approval-3",
          cardVersion: 1,
          idempotencyKey: "shared-key-0001",
          auditRef: third.auditRef,
          action: "approve",
          route: "app",
        },
      }),
    );
    expect(thirdApplied.cardVersion).toBe(2);

    await issue(service, approvalCard("approval-4", { idempotencyKey: "shared-key-0002" }));
    const fourth = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "approval-4" } }),
    );
    const fourthCommand = commandFor(fourth, "approve", "app", {
      idempotencyKey: "shared-key-0002",
    });
    await service.submit({ actor: actorA, input: fourthCommand });
    await expect(service.submit({ actor: actorB, input: fourthCommand })).rejects.toMatchObject({
      code: CARD_ERROR_CODES.stale,
      kind: "CONFLICT",
    });

    // Two different actors racing on the same cardVersion yield exactly one winner and one stale error.
    await issue(service, approvalCard("approval-race"));
    const raceInitial = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-race" },
      }),
    );
    const raceResults = await Promise.allSettled([
      service.submit({ actor: actorA, input: commandFor(raceInitial, "approve", "app") }),
      service.submit({ actor: actorB, input: commandFor(raceInitial, "reject", "app") }),
    ]);
    expect(raceResults.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const loser = raceResults.find((result) => result.status === "rejected");
    expect(loser?.reason).toMatchObject({ code: CARD_ERROR_CODES.stale, kind: "CONFLICT" });
    expect(
      state.events.filter((event) => event.cardId === "approval-race").map((event) => event.type),
    ).toHaveLength(2);

    // Replaying an earlier idempotent command after later bumps returns the latest authoritative state.
    await issue(service, approvalCard("approval-advance"));
    const v1 = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-advance" },
      }),
    );
    const editV1 = commandFor(v1, "edit", "app", { value: "updated scope" });
    const v2 = expectAuthoritative(await service.submit({ actor: actorA, input: editV1 }));
    const v3 = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(v2, "approve", "app") }),
    );
    expect(v3.cardVersion).toBe(3);
    const lateReplay = expectAuthoritative(await service.submit({ actor: actorA, input: editV1 }));
    expect(lateReplay.replayed).toBe(true);
    expect(lateReplay.cardVersion).toBe(3);
    expect(lateReplay.card).toMatchObject({
      cardType: "approval",
      status: "approved",
      scope: "updated scope",
    });
  });

  it("keeps double-clicks and device replays to one side effect", async () => {
    const { service, state, sa } = setup();
    await issue(service, browserCard("browser-1"));
    const initial = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "browser-1" } }),
    );
    const release = commandFor(initial, "release", "sa");
    const [first, second] = await Promise.all([
      service.submit({ actor: actorA, input: release }),
      service.submit({ actor: actorA, input: release }),
    ]);
    const snapshots = [expectAuthoritative(first), expectAuthoritative(second)];
    expect(snapshots.every((snapshot) => snapshot.cardVersion === 2)).toBe(true);
    expect(snapshots.filter((snapshot) => snapshot.replayed === true)).toHaveLength(1);
    expect(sa.calls).toHaveLength(1);
    expect(state.effects).toHaveLength(1);
    expect(state.effects[0]?.idempotencyKey).toBe(initial.idempotencyKey);
    expect(state.submissions.size).toBe(1);
    expect(state.events.map((event) => event.type)).toEqual([
      "card.issued",
      "browser_session.released",
    ]);

    const laterReplay = expectAuthoritative(
      await service.submit({ actor: actorA, input: release }),
    );
    expect(laterReplay.replayed).toBe(true);
    expect(laterReplay.cardVersion).toBe(2);
    expect(sa.calls).toHaveLength(1);
    expect(state.events).toHaveLength(2);

    const body = JSON.parse(String(sa.calls[0]?.init.body)) as Record<string, unknown>;
    expect(sa.calls[0]?.url).toBe(`${SA_ENDPOINT}/v1/sa/execute`);
    expect(sa.calls[0]?.init.method).toBe("POST");
    expect(sa.calls[0]?.init.redirect).toBe("error");
    expect(body).toMatchObject({
      cardId: "browser-1",
      cardVersion: 1,
      action: "browser_release",
      idempotencyKey: initial.idempotencyKey,
    });
    expect(typeof body.sessionId).toBe("string");
    const headers = sa.calls[0]?.init.headers as Record<string, string>;
    const expectedToken = createHmac("sha256", "test-secret")
      .update(`sa-session:${String(body.sessionId)}`)
      .digest("base64url");
    expect(headers.authorization).toBe(`Bearer ${expectedToken}`);
  });

  it("reconciles reconnects from read without auto-resubmitting mutations", async () => {
    const { service } = setup();
    const uiFuture = new Date(Math.max(Date.now(), NOW_MS) + 24 * 60 * 60 * 1000).toISOString();
    await issue(service, approvalCard("approval-reconnect", { expiresAt: uiFuture }));
    const initial = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-reconnect" },
      }),
    );
    const makeTransport = () => {
      const submit = vi.fn(async (command: CardCommand) => {
        try {
          const snapshot = await service.submit({
            actor: actorA,
            input: { ...command, messageId: MESSAGE },
          });
          return {
            card: snapshot.mode === "authoritative" ? snapshot.card : null,
            routes: snapshot.routes,
          };
        } catch (error) {
          if (error instanceof ClientError && error.code === CARD_ERROR_CODES.stale) return "stale";
          if (error instanceof ClientError && error.code === CARD_ERROR_CODES.conflict)
            return "conflict";
          throw error;
        }
      });
      return {
        submit,
        transport: {
          read: async () => {
            const snapshot = await service.read({
              actor: actorA,
              input: { messageId: MESSAGE, cardId: "approval-reconnect" },
            });
            return {
              card: snapshot.mode === "authoritative" ? snapshot.card : null,
              routes: snapshot.routes,
            };
          },
          submit,
        },
      };
    };
    const deviceA = makeTransport();
    const sessionA = createCardSession(
      { card: initial.card, routes: initial.routes },
      deviceA.transport as never,
    );
    await sessionA.reconcile();
    await sessionA.send(sessionA.get().card, { action: "approve" }, true);
    expect(sessionA.get().phase).toBe("confirmed");
    expect(sessionA.get().card.cardVersion).toBe(2);
    expect(sessionA.get().card).toMatchObject({ cardType: "approval", status: "approved" });
    expect(deviceA.submit).toHaveBeenCalledTimes(1);

    const deviceB = makeTransport();
    const sessionB = createCardSession(
      { card: initial.card, routes: initial.routes },
      deviceB.transport as never,
    );
    await sessionB.reconcile();
    expect(sessionB.get().phase).toBe("ready");
    expect(sessionB.get().card.cardVersion).toBe(2);
    expect(sessionB.get().card).toMatchObject({ cardType: "approval", status: "approved" });
    expect(deviceB.submit).not.toHaveBeenCalled();
    await sessionB.send(sessionB.get().card, { action: "approve" }, true);
    expect(deviceB.submit).not.toHaveBeenCalled();
  });

  it("expires cards on read once and rejects late submissions", async () => {
    let clock = NOW_MS;
    const { service, state } = setup({ now: () => new Date(clock) });
    await issue(service, approvalCard("approval-expire", { expiresAt: FUTURE }));
    await issue(service, browserCard("browser-expire", { expiresAt: FUTURE }));
    await issue(
      service,
      rideCard("ride-expire", { status: "awaiting_approval", expiresAt: FUTURE }),
    );
    const before = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-expire" },
      }),
    );
    const beforeBrowser = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "browser-expire" },
      }),
    );
    const beforeRide = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "ride-expire" } }),
    );

    clock = NOW_MS + 2 * 60 * 60 * 1000;
    const expired = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-expire" },
      }),
    );
    expect(expired.cardVersion).toBe(2);
    expect(expired.card.idempotencyKey).not.toBe(before.idempotencyKey);
    expect(expired.card).toMatchObject({ cardType: "approval", status: "expired" });
    expect(expired.permissions).toEqual({
      submit: false,
      actions: [],
      reason: "expired",
    });
    expect(expired.routes).toEqual({});
    expect(expired.capabilities).toEqual([]);
    expect(expired.events.map((event) => event.type)).toEqual(["card.issued", "approval.expired"]);
    expect(expired.events[1]?.actorUserId).toBeNull();
    expect(expired.events[1]?.detail).toMatchObject({ reconciled: true });

    const repeated = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-expire" },
      }),
    );
    expect(repeated.cardVersion).toBe(2);
    expect(repeated.events).toHaveLength(2);
    expect(
      state.events.filter(
        (event) => event.cardId === "approval-expire" && event.type === "approval.expired",
      ),
    ).toHaveLength(1);

    await expect(
      service.submit({ actor: actorA, input: commandFor(expired, "approve") }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.expired,
      kind: "CONFLICT",
    });
    await expect(
      service.submit({ actor: actorA, input: commandFor(before, "approve") }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.stale,
      kind: "CONFLICT",
    });

    const expiredBrowser = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "browser-expire" },
      }),
    );
    expect(expiredBrowser.card).toMatchObject({ cardType: "browser_session", status: "expired" });
    expect(expiredBrowser.permissions.reason).toBe("expired");
    expect(
      [...state.saSessions.values()].filter(
        (session) => session.cardId === "browser-expire" && session.releasedAt !== null,
      ),
    ).toHaveLength(1);
    await expect(
      service.submit({ actor: actorA, input: commandFor(beforeBrowser, "release", "sa") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.stale });
    await expect(
      service.submit({ actor: actorA, input: commandFor(expiredBrowser, "release", "sa") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.expired });

    const expiredRide = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "ride-expire" } }),
    );
    expect(expiredRide.card).toMatchObject({ cardType: "ride", status: "expired" });
    expect(expiredRide.events.map((event) => event.type)).toEqual(["card.issued", "ride.expired"]);
    await expect(
      service.submit({ actor: actorA, input: commandFor(beforeRide, "approve") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.stale });
  });

  it("keeps text-extracted cards in preview mode until the server issues them", async () => {
    const fenced = approvalCard("fenced-1");
    const { service, sa } = setup({ blocks: fenceBlock(fenced) });
    const preview = await service.read({
      actor: actorA,
      input: { messageId: MESSAGE, cardId: "fenced-1" },
    });
    expect(preview.mode).toBe("preview");
    if (preview.mode !== "preview") throw new Error("expected preview");
    expect(preview.authoritative).toBe(false);
    expect(preview.serverIssued).toBe(false);
    expect(preview.card?.cardId).toBe("fenced-1");
    expect(preview.routes).toEqual({});
    expect(preview.capabilities).toEqual([]);
    expect(preview.permissions).toEqual({ submit: false, actions: [], reason: "preview" });
    expect(preview.events).toEqual([]);
    await expect(
      service.submit({
        actor: actorA,
        input: commandFromCard(fenced, "approve", "app"),
      }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.previewOnly,
      kind: "FORBIDDEN",
    });
    expect(sa.calls).toHaveLength(0);

    await issue(service, fenced);
    const issued = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "fenced-1" } }),
    );
    expect(issued.serverIssued).toBe(true);
    expect(issued.permissions).toEqual({
      submit: true,
      actions: ["approve", "reject", "edit"],
    });
    const applied = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(issued, "approve") }),
    );
    expect(applied.card).toMatchObject({ status: "approved" });
    expect(applied.events.map((event) => event.type)).toEqual(["card.issued", "approval.approved"]);

    const invalidFence = {
      ...fenced,
      cardId: "fenced-bad",
      schemaVersion: 99,
    };
    const malformed = setup({ blocks: fenceBlock(invalidFence) });
    const previewBad = await malformed.service.read({
      actor: actorA,
      input: { messageId: MESSAGE, cardId: "fenced-bad" },
    });
    expect(previewBad.mode).toBe("preview");
    if (previewBad.mode !== "preview") throw new Error("expected preview");
    expect(previewBad.card).toBeNull();
    expect(previewBad.fallbackText).toBe("Fallback text");
    expect(previewBad.permissions).toEqual({ submit: false, actions: [], reason: "preview" });
    expect(previewBad.capabilities).toEqual([]);
    await expect(
      malformed.service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "missing-fence" },
      }),
    ).rejects.toBeInstanceOf(IsolationError);
  });

  it("gates browser and map execution on a validated sa lease with no fallback", async () => {
    const { service, state, sa } = setup();
    await issue(service, browserCard("browser-gate"));
    const browser = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "browser-gate" } }),
    );
    expect(browser.routes).toEqual({ release: "sa", handoff: "sa" });
    expect(browser.capabilities).toEqual([
      { action: "release", route: "sa", requiresConfirmation: true },
      { action: "handoff", route: "sa", requiresConfirmation: true },
    ]);
    expect(browser.permissions).toEqual({
      submit: true,
      actions: ["release", "handoff"],
    });

    await expect(
      service.submit({ actor: actorA, input: commandFor(browser, "release", "app") }),
    ).rejects.toMatchObject({
      code: CARD_ERROR_CODES.capabilityDenied,
      kind: "FORBIDDEN",
    });
    expect(sa.calls).toHaveLength(0);
    expect(state.cards.get("browser-gate")?.cardVersion).toBe(1);

    const released = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(browser, "release", "sa") }),
    );
    expect(released.card).toMatchObject({ cardType: "browser_session", status: "released" });
    expect(released.permissions).toEqual({
      submit: false,
      actions: [],
      reason: "unavailable",
    });
    expect(sa.calls).toHaveLength(1);
    expect(
      [...state.saSessions.values()].filter(
        (session) => session.cardId === "browser-gate" && session.releasedAt !== null,
      ),
    ).toHaveLength(1);

    await issue(service, browserCard("browser-handoff"));
    const handoff = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "browser-handoff" },
      }),
    );
    const handedOff = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(handoff, "handoff", "sa") }),
    );
    expect(handedOff.card).toMatchObject({ cardType: "browser_session", status: "locked" });
    expect(handedOff.events.map((event) => event.type)).toEqual([
      "card.issued",
      "browser_session.handoff",
    ]);
    expect(sa.calls).toHaveLength(2);
    const handoffBody = JSON.parse(String(sa.calls[1]?.init.body)) as Record<string, unknown>;
    expect(handoffBody.action).toBe("browser_handoff");

    const location = locationCard("location-gate");
    await issue(service, location);
    const locationSnapshot = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "location-gate" } }),
    );
    expect(locationSnapshot.routes).toEqual({
      map: "sa",
      task: "app",
      calendar: "app",
    });
    expect(locationSnapshot.capabilities.find((entry) => entry.action === "map")).toEqual({
      action: "map",
      route: "sa",
      requiresConfirmation: false,
    });
    await expect(
      service.submit({
        actor: actorA,
        input: commandFor(locationSnapshot, "map", "app", {
          value: mapDestination(location),
        }),
      }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
    expect(sa.calls).toHaveLength(2);
    await expect(
      service.submit({
        actor: actorA,
        input: commandFor(locationSnapshot, "map", "sa", {
          value: "https://evil.example/maps",
        }),
      }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });
    expect(sa.calls).toHaveLength(2);
    const mapped = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: commandFor(locationSnapshot, "map", "sa", {
          value: mapDestination(location),
        }),
      }),
    );
    expect(mapped.cardVersion).toBe(2);
    expect(sa.calls).toHaveLength(3);
    expect(mapped.events.map((event) => event.type)).toEqual([
      "card.issued",
      "location.map_requested",
    ]);
    const mapBody = JSON.parse(String(sa.calls[2]?.init.body)) as {
      action: string;
      payload: { url: string };
    };
    expect(mapBody.action).toBe("map");
    expect(mapBody.payload.url).toBe(mapDestination(location));

    const tasked = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(mapped, "task", "app") }),
    );
    expect(tasked.events.map((event) => event.type)).toEqual([
      "card.issued",
      "location.map_requested",
      "location.task_requested",
    ]);
    const calendared = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(tasked, "calendar", "app") }),
    );
    expect(calendared.events.map((event) => event.type)).toEqual([
      "card.issued",
      "location.map_requested",
      "location.task_requested",
      "location.calendar_requested",
    ]);
    expect(sa.calls).toHaveLength(3);

    const browserApproval = approvalCard("approval-browser", {
      operation: "browser",
      scope: "Open the billing page",
    });
    await issue(service, browserApproval);
    const approvalSnapshot = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "approval-browser" },
      }),
    );
    expect(approvalSnapshot.routes).toEqual({
      approve: "sa",
      reject: "sa",
      edit: "sa",
    });
    await expect(
      service.submit({ actor: actorA, input: commandFor(approvalSnapshot, "approve", "app") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
    expect(sa.calls).toHaveLength(3);
    const approvedBrowser = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: commandFor(approvalSnapshot, "approve", "sa"),
      }),
    );
    expect(approvedBrowser.card).toMatchObject({ status: "approved" });
    expect(sa.calls).toHaveLength(4);
    const approvalBody = JSON.parse(String(sa.calls[3]?.init.body)) as Record<string, unknown>;
    expect(approvalBody.action).toBe("browser_approval");
  });

  it("refuses every browser and map action when sa is missing or the endpoint is unsafe", async () => {
    for (const endpoint of [
      null,
      "http://sa.example.com",
      "https://127.0.0.1",
      "https://localhost",
      "https://10.0.0.5",
      "https://browser.internal",
      "https://sa.example.com.",
      "https://169.254.169.254",
    ]) {
      const { service, sa, state } = setup({ endpoint });
      await issue(service, browserCard("browser-no-sa"));
      const snapshot = expectAuthoritative(
        await service.read({
          actor: actorA,
          input: { messageId: MESSAGE, cardId: "browser-no-sa" },
        }),
      );
      expect(snapshot.routes).toEqual({});
      expect(snapshot.capabilities).toEqual([]);
      expect(snapshot.permissions).toEqual({
        submit: false,
        actions: [],
        reason: "unavailable",
      });
      await expect(
        service.submit({ actor: actorA, input: commandFor(snapshot, "release", "sa") }),
      ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
      await expect(
        service.submit({ actor: actorA, input: commandFor(snapshot, "release", "app") }),
      ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
      expect(sa.calls).toHaveLength(0);
      expect(state.saSessions.size).toBe(0);
      expect(state.cards.get("browser-no-sa")?.cardVersion).toBe(1);

      const location = locationCard("location-no-sa");
      await issue(service, location);
      const locationSnapshot = expectAuthoritative(
        await service.read({
          actor: actorA,
          input: { messageId: MESSAGE, cardId: "location-no-sa" },
        }),
      );
      expect(locationSnapshot.routes).toEqual({ task: "app", calendar: "app" });
      await expect(
        service.submit({
          actor: actorA,
          input: commandFor(locationSnapshot, "map", "sa", {
            value: mapDestination(location),
          }),
        }),
      ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
      await expect(
        service.submit({
          actor: actorA,
          input: commandFor(locationSnapshot, "map", "app", {
            value: mapDestination(location),
          }),
        }),
      ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
      expect(sa.calls).toHaveLength(0);
    }
  });

  it("rejects a tampered lease endpoint and enforces the lease holder", async () => {
    const { service, state, sa } = setup();
    await issue(service, browserCard("browser-tamper"));
    const session = [...state.saSessions.values()][0];
    if (!session) throw new Error("expected sa session");
    state.saSessions.set(session.id, { ...session, endpoint: "http://127.0.0.1:9999" });
    const tampered = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "browser-tamper" },
      }),
    );
    expect(tampered.routes).toEqual({});
    expect(tampered.permissions).toEqual({
      submit: false,
      actions: [],
      reason: "unavailable",
    });
    await expect(
      service.submit({ actor: actorA, input: commandFor(tampered, "release", "sa") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
    expect(sa.calls).toHaveLength(0);

    await issue(service, browserCard("browser-holder"));
    const holderSession = [...state.saSessions.values()].find(
      (entry) => entry.cardId === "browser-holder",
    );
    if (!holderSession) throw new Error("expected holder session");
    state.saSessions.set(holderSession.id, { ...holderSession, holderUserId: OTHER_USER });
    const wrongActor = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "browser-holder" },
      }),
    );
    expect(wrongActor.routes).toEqual({});
    await expect(
      service.submit({ actor: actorA, input: commandFor(wrongActor, "release", "sa") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied });
    const rightActor = expectAuthoritative(
      await service.read({
        actor: actorB,
        input: { messageId: MESSAGE, cardId: "browser-holder" },
      }),
    );
    expect(rightActor.routes).toEqual({ release: "sa", handoff: "sa" });
    const released = expectAuthoritative(
      await service.submit({ actor: actorB, input: commandFor(rightActor, "release", "sa") }),
    );
    expect(released.card).toMatchObject({ status: "released" });
    expect(sa.calls).toHaveLength(1);
  });

  it("rolls back card state and lease when the isolated side effect fails, then replays safely", async () => {
    const memory = memoryStore();
    let fail = true;
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response("{}", { status: fail ? 500 : 200 });
    }) as typeof fetch;
    const service = createInteractiveCardService({
      store: memory.store,
      sa: createSaIsolation({
        endpoint: SA_ENDPOINT,
        fetch: fetchImpl,
        secret: "test-secret",
      }),
      now: () => new Date(NOW_MS),
    });
    await issue(service, browserCard("browser-effect"));
    const snapshot = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "browser-effect" },
      }),
    );
    const release = commandFor(snapshot, "release", "sa");
    await expect(service.submit({ actor: actorA, input: release })).rejects.toMatchObject({
      code: CARD_ERROR_CODES.saUnavailable,
      kind: "SERVICE_UNAVAILABLE",
    });
    expect(memory.state.cards.get("browser-effect")?.cardVersion).toBe(1);
    expect(memory.state.submissions.size).toBe(0);
    expect(memory.state.events).toHaveLength(1);
    expect(
      [...memory.state.saSessions.values()].every((session) => session.releasedAt === null),
    ).toBe(true);
    expect(calls).toHaveLength(1);

    fail = false;
    const retried = expectAuthoritative(await service.submit({ actor: actorA, input: release }));
    expect(retried.card).toMatchObject({ status: "released" });
    expect(retried.cardVersion).toBe(2);
    expect(calls).toHaveLength(2);
    expect(memory.state.submissions.size).toBe(1);
    expect(memory.state.events.map((event) => event.type)).toEqual([
      "card.issued",
      "browser_session.released",
    ]);
    const replayed = expectAuthoritative(await service.submit({ actor: actorA, input: release }));
    expect(replayed.replayed).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("covers approval, selection, task handoff and conflict lifecycle events", async () => {
    const { service, state } = setup();
    await issue(service, approvalCard("approval-edit"));
    const approval = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "approval-edit" } }),
    );
    await expect(
      service.submit({
        actor: actorA,
        input: commandFor(approval, "edit", "app", { value: "weekly report" }),
      }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });
    const edited = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: commandFor(approval, "edit", "app", { value: "monthly report" }),
      }),
    );
    expect(edited.card).toMatchObject({ status: "pending", scope: "monthly report" });
    expect(edited.events.map((event) => event.type)).toEqual(["card.issued", "approval.edited"]);
    const rejected = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: commandFor(edited, "reject", "app", { value: "Not this week" }),
      }),
    );
    expect(rejected.card).toMatchObject({ status: "rejected" });
    expect(rejected.events.at(-1)).toMatchObject({
      type: "approval.rejected",
      detail: { reason: "Not this week" },
    });

    await issue(service, selectionCard("selection-1"));
    const selection = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "selection-1" } }),
    );
    expect(selection.routes).toEqual({ confirm: "app", delegate: "app" });
    await expect(
      service.submit({
        actor: actorA,
        input: commandFor(selection, "confirm", "app", { value: ["missing"] }),
      }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });
    const confirmed = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: commandFor(selection, "confirm", "app", { value: ["opt-a", "opt-b"] }),
      }),
    );
    expect(confirmed.card).toMatchObject({
      status: "confirmed",
      selected: ["opt-a", "opt-b"],
    });
    expect(confirmed.events.at(-1)).toMatchObject({
      type: "selection.confirmed",
      detail: { selected: ["opt-a", "opt-b"] },
    });
    await issue(service, selectionCard("selection-delegate", { delegate: true }));
    const delegable = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "selection-delegate" },
      }),
    );
    const delegated = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(delegable, "delegate", "app") }),
    );
    expect(delegated.card).toMatchObject({ status: "confirmed" });
    expect(delegated.events.at(-1)?.type).toBe("selection.delegated");
    await issue(service, selectionCard("selection-nodelegate", { delegate: false }));
    const noDelegate = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "selection-nodelegate" },
      }),
    );
    expect(noDelegate.routes).toEqual({ confirm: "app" });
    await expect(
      service.submit({ actor: actorA, input: commandFor(noDelegate, "delegate", "app") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });

    await issue(service, handoffCard("handoff-1"));
    const handoff = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "handoff-1" } }),
    );
    expect(handoff.routes).toEqual({ task: "app" });
    await expect(
      service.submit({
        actor: actorA,
        input: commandFor(handoff, "task", "app", { value: "not-a-column" }),
      }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });
    const moved = expectAuthoritative(
      await service.submit({
        actor: actorA,
        input: commandFor(handoff, "task", "app", { value: "in_progress" }),
      }),
    );
    expect(moved.card).toMatchObject({ status: "confirmed", column: "in_progress" });
    expect(moved.events.at(-1)).toMatchObject({
      type: "task_handoff.confirmed",
      detail: { column: "in_progress" },
    });

    await issue(service, conflictCard("conflict-1"));
    const conflict = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "conflict-1" } }),
    );
    expect(conflict.routes).toEqual({ first: "app", second: "app", task: "app" });
    expect(conflict.capabilities).toEqual([
      { action: "first", route: "app", requiresConfirmation: true },
      { action: "second", route: "app", requiresConfirmation: true },
      { action: "task", route: "app", requiresConfirmation: false },
    ]);
    const resolved = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(conflict, "first", "app") }),
    );
    expect(resolved.card).toMatchObject({ status: "confirmed" });
    expect(resolved.events.at(-1)).toMatchObject({
      type: "conflict.resolved",
      detail: { choice: "first" },
    });
    expect(state.events.filter((event) => event.cardId === "conflict-1")).toHaveLength(2);
  });

  it("runs the ride state machine and rejects reopening a completed ride", async () => {
    const { service } = setup();
    await issue(service, rideCard("ride-flow"));
    const draft = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "ride-flow" } }),
    );
    expect(draft.routes).toEqual({ request: "app", cancel: "app" });
    expect(draft.capabilities).toEqual([
      { action: "request", route: "app", requiresConfirmation: true },
      { action: "cancel", route: "app", requiresConfirmation: true },
    ]);
    const requested = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(draft, "request", "app") }),
    );
    expect(requested.card).toMatchObject({ cardType: "ride", status: "awaiting_approval" });
    expect(requested.routes).toEqual({ approve: "app", cancel: "app" });
    await expect(
      service.submit({ actor: actorA, input: commandFor(requested, "request", "app") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });
    const approved = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(requested, "approve", "app") }),
    );
    expect(approved.card).toMatchObject({ status: "dispatching" });
    const cancelled = expectAuthoritative(
      await service.submit({ actor: actorA, input: commandFor(approved, "cancel", "app") }),
    );
    expect(cancelled.card).toMatchObject({ status: "cancelled" });
    expect(cancelled.routes).toEqual({});
    expect(cancelled.permissions).toEqual({
      submit: false,
      actions: [],
      reason: "unavailable",
    });
    await expect(
      service.submit({ actor: actorA, input: commandFor(cancelled, "cancel", "app") }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });

    await issue(service, rideCard("ride-completed", { status: "completed" }));
    const completed = expectAuthoritative(
      await service.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "ride-completed" },
      }),
    );
    expect(completed.permissions).toEqual({
      submit: false,
      actions: [],
      reason: "unavailable",
    });
    for (const action of ["request", "approve", "cancel"] as const) {
      await expect(
        service.submit({ actor: actorA, input: commandFor(completed, action, "app") }),
      ).rejects.toMatchObject({ code: CARD_ERROR_CODES.conflict });
    }
  });

  it("issues and reads all seven card types through one authoritative contract", async () => {
    const { service } = setup();
    const cards = [
      approvalCard("all-approval"),
      selectionCard("all-selection"),
      locationCard("all-location"),
      rideCard("all-ride"),
      handoffCard("all-handoff"),
      browserCard("all-browser"),
      conflictCard("all-conflict"),
    ] as const;
    for (const card of cards) await issue(service, card);
    for (const card of cards) {
      const snapshot = expectAuthoritative(
        await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: card.cardId } }),
      );
      expect(snapshot.card.cardType).toBe(card.cardType);
      expect(snapshot.cardVersion).toBe(1);
      expect(snapshot.serverIssued).toBe(true);
      expect(snapshot.events[0]?.type).toBe("card.issued");
    }
  });
});

describe("cards RPC routes", () => {
  function rpcDeps(options: {
    store: InteractiveCardStore;
    saFetch?: typeof fetch;
    now?: () => Date;
  }) {
    return {
      prisma: {} as PrismaClient,
      events: { publishSpaceChange: vi.fn(async () => undefined) },
      jobs: { enqueue: vi.fn(async () => undefined), cancel: vi.fn(async () => undefined) },
      env: {
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: "http://127.0.0.1:5173",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
        saIsolatedEndpoint: SA_ENDPOINT,
      },
      dataDir: "/tmp/parallax-cards-test",
      cards: {
        store: options.store,
        saEndpoint: SA_ENDPOINT,
        saFetch: options.saFetch,
        saSecret: "test-secret",
        now: options.now ?? (() => new Date(NOW_MS)),
      },
    } as unknown as RouterDeps;
  }

  it("routes read and submit with mapped validation, auth and capability errors", async () => {
    const memory = memoryStore({
      messages: [
        message([
          ...fenceBlock(approvalCard("http-fence")),
          { kind: "text", text: "Preview only" },
        ]),
      ],
    });
    const sa = saFetchSpy();
    const service = createInteractiveCardService({
      store: memory.store,
      sa: createSaIsolation({ endpoint: SA_ENDPOINT, fetch: sa.fetch, secret: "test-secret" }),
      now: () => new Date(NOW_MS),
    });
    await issue(service, approvalCard("http-approval"));
    await issue(service, browserCard("http-browser"));
    const handler = appHandler(rpcDeps({ store: memory.store, saFetch: sa.fetch }));
    const actor = {
      spaceId: SPACE,
      userId: USER,
      email: "user@example.test",
      isDeploymentOwner: false,
    } satisfies Actor;
    const call = async (
      procedure: "read" | "submit",
      json: unknown,
      contextActor: Actor | null = actor,
    ) => {
      const response = await handle(
        handler,
        new Request(`http://127.0.0.1/rpc/cards/${procedure}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ json }),
        }),
        { prefix: "/rpc", context: contextActor ? { actor: contextActor } : ({} as never) },
      );
      const body = (await response.json().catch(() => null)) as {
        json?: Record<string, unknown>;
      } | null;
      return { response, body };
    };

    const read = await call("read", { messageId: MESSAGE, cardId: "http-approval" });
    expect(read.response.status).toBe(200);
    expect(read.body?.json).toMatchObject({
      mode: "authoritative",
      cardId: "http-approval",
      cardVersion: 1,
      auditRef: "http-approval-audit",
      permissions: { submit: true, actions: ["approve", "reject", "edit"] },
    });

    const unauthorized = await call("read", { messageId: MESSAGE, cardId: "http-approval" }, null);
    expect(unauthorized.response.status).toBe(401);
    expect(unauthorized.body?.json?.code).toBe("UNAUTHORIZED");

    const foreignActor = {
      spaceId: OTHER_SPACE,
      userId: OTHER_USER,
      email: "other@example.test",
      isDeploymentOwner: false,
    } satisfies Actor;
    const notFound = await call(
      "read",
      { messageId: MESSAGE, cardId: "http-approval" },
      foreignActor,
    );
    expect(notFound.response.status).toBe(404);
    expect(notFound.body?.json?.code).toBe("NOT_FOUND");

    const invalid = await call("submit", {
      messageId: MESSAGE,
      cardId: "http-approval",
      action: "approve",
    });
    expect(invalid.response.status).toBe(400);
    expect(invalid.body?.json?.code).toBe("BAD_REQUEST");

    const preview = await call("read", { messageId: MESSAGE, cardId: "http-fence" });
    expect(preview.response.status).toBe(200);
    expect(preview.body?.json).toMatchObject({
      mode: "preview",
      authoritative: false,
      serverIssued: false,
      permissions: { submit: false, actions: [], reason: "preview" },
    });
    const previewSubmit = await call("submit", {
      messageId: MESSAGE,
      cardId: "http-fence",
      cardVersion: 1,
      idempotencyKey: "http-fence-key-1",
      auditRef: "http-fence-audit",
      action: "approve",
      route: "app",
    });
    expect(previewSubmit.response.status).toBe(403);
    expect(previewSubmit.body?.json?.code).toBe(CARD_ERROR_CODES.previewOnly);

    const snapshot = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "http-approval" } }),
    );
    const deniedRoute = await call("submit", commandFor(snapshot, "approve", "sa"));
    expect(deniedRoute.response.status).toBe(403);
    expect(deniedRoute.body?.json?.code).toBe(CARD_ERROR_CODES.capabilityDenied);

    const firstSubmit = await call("submit", commandFor(snapshot, "approve", "app"));
    expect(firstSubmit.response.status).toBe(200);
    expect(firstSubmit.body?.json).toMatchObject({
      mode: "authoritative",
      cardVersion: 2,
      card: { cardType: "approval", status: "approved" },
    });
    const replay = await call("submit", commandFor(snapshot, "approve", "app"));
    expect(replay.response.status).toBe(200);
    expect(replay.body?.json).toMatchObject({ cardVersion: 2, replayed: true });
    const stale = await call("submit", {
      ...commandFor(snapshot, "approve", "app"),
      cardVersion: 2,
      idempotencyKey: "stale-key-0001",
    });
    expect(stale.response.status).toBe(409);
    expect(stale.body?.json?.code).toBe(CARD_ERROR_CODES.stale);
    const conflict = await call("submit", {
      ...commandFor(snapshot, "approve", "app"),
      action: "reject",
    });
    expect(conflict.response.status).toBe(409);
    expect(conflict.body?.json?.code).toBe(CARD_ERROR_CODES.conflict);

    const browserSnapshot = expectAuthoritative(
      await service.read({ actor: actorA, input: { messageId: MESSAGE, cardId: "http-browser" } }),
    );
    expect(browserSnapshot.routes).toEqual({ release: "sa", handoff: "sa" });
  });

  it("fails closed when the sa secret is missing even with a valid endpoint", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    const sa = createSaIsolation({ endpoint: SA_ENDPOINT, fetch: fetchSpy, secret: "" });
    await expect(
      sa.execute({
        endpoint: SA_ENDPOINT,
        sessionId: "lease-1",
        cardId: "browser-no-secret",
        cardVersion: 1,
        action: "browser_release",
        idempotencyKey: "browser-no-secret-key-1",
        payload: { action: "release", cardType: "browser_session" },
      }),
    ).rejects.toMatchObject({ code: CARD_ERROR_CODES.capabilityDenied, kind: "FORBIDDEN" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("answers 503 CARD_SA_UNAVAILABLE when the isolated endpoint fails", async () => {
    const memory = memoryStore();
    const failingFetch = (async () => new Response("{}", { status: 500 })) as typeof fetch;
    const setupService = createInteractiveCardService({
      store: memory.store,
      sa: createSaIsolation({ endpoint: SA_ENDPOINT, fetch: failingFetch, secret: "test-secret" }),
      now: () => new Date(NOW_MS),
    });
    await issue(setupService, browserCard("http-fail"));
    const snapshot = expectAuthoritative(
      await setupService.read({
        actor: actorA,
        input: { messageId: MESSAGE, cardId: "http-fail" },
      }),
    );
    const handler = appHandler(rpcDeps({ store: memory.store, saFetch: failingFetch }));
    const actor = {
      spaceId: SPACE,
      userId: USER,
      email: "user@example.test",
      isDeploymentOwner: false,
    } satisfies Actor;
    const response = await handle(
      handler,
      new Request("http://127.0.0.1/rpc/cards/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: commandFor(snapshot, "release", "sa") }),
      }),
      { prefix: "/rpc", context: { actor } as never },
    );
    const body = (await response.json()) as { json?: Record<string, unknown> };
    expect(response.status).toBe(503);
    expect(body.json?.code).toBe(CARD_ERROR_CODES.saUnavailable);
    expect(memory.state.cards.get("http-fail")?.cardVersion).toBe(1);
  });
});
