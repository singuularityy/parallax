import type { Action, Card, Intent } from "./contract.js";
import {
  allowed,
  canMoveRide,
  cardSchema,
  isIsolatedCardAction,
  requiresConfirmation,
  rideStages,
} from "./contract.js";

export type Route = "sa" | "app";
export type Snapshot = { card: unknown; routes: Partial<Record<Action, Route>>; preview?: Blob };
export type Command = Pick<Card, "cardId" | "cardVersion" | "idempotencyKey" | "auditRef"> &
  Intent & { route: Route };
export type Transport = {
  // Bound by the host to one account, space, message and card. Reads must bypass caches.
  read: () => Promise<Snapshot>;
  submit: (command: Command) => Promise<Snapshot | "stale" | "conflict">;
};
type Phase = "ready" | "submitting" | "reconciling" | "failed" | "stale" | "conflict" | "confirmed";
type State = { card: Card; routes: Snapshot["routes"]; phase: Phase; preview?: Blob };
export function routeFor(state: State, a: Action) {
  const c = state.card;
  const route = state.routes[a];
  const isolated = isIsolatedCardAction(c, a);
  if (route === "sa" || (!isolated && route === "app")) return route;
  return undefined;
}
export function needsConfirmation(card: Card, a: Action) {
  return requiresConfirmation(card, a);
}
function validTransition(old: Card, next: Card, action?: Action) {
  if (old.cardType === "ride" && next.cardType === "ride") {
    if (action) {
      const target =
        action === "request"
          ? "awaiting_approval"
          : action === "approve"
            ? "dispatching"
            : "cancelled";
      return next.status === target && canMoveRide(old.status, target);
    }
    // Reconnects may skip intermediate updates, but never reopen a terminal ride.
    if (next.status === old.status || canMoveRide(old.status, next.status)) return true;
    return (
      rideStages.indexOf(old.status) < rideStages.indexOf(next.status) &&
      rideStages.indexOf(next.status) <= rideStages.indexOf("completed")
    );
  }
  if (!("status" in old) || !("status" in next)) return true;
  if (old.status !== "pending" && old.status !== "locked") return old.status === next.status;
  if (!action) return true;
  if (old.cardType === "approval")
    return (
      next.status ===
      (action === "approve" ? "approved" : action === "reject" ? "rejected" : "pending")
    );
  if (old.cardType === "browser_session")
    return next.status === (action === "release" ? "released" : "locked");
  return next.status === "confirmed";
}
// One session per trusted message/card, retained by the adapter across transcript remounts.
export function createCardSession(initial: Snapshot, transport: Transport) {
  const first = cardSchema.parse(initial.card);
  let state: State = { ...initial, card: first, phase: "ready" };
  let attempted: Command | undefined;
  const listeners = new Set<() => void>();
  function publish(next: State) {
    state = next;
    for (const notify of listeners) notify();
  }
  function phase(next: Phase) {
    publish({ ...state, phase: next });
  }
  function busy() {
    return state.phase === "submitting" || state.phase === "reconciling";
  }
  function accept(next: Snapshot, submitted?: Action, preflight = false) {
    const parsed = cardSchema.safeParse(next.card);
    const old = state.card,
      c = parsed.data;
    if (
      !c ||
      c.cardId !== old.cardId ||
      c.cardType !== old.cardType ||
      c.auditRef !== old.auditRef ||
      c.actorRole !== old.actorRole
    ) {
      phase("failed");
      return false;
    }
    if (c.cardVersion < old.cardVersion) {
      phase("stale");
      return false;
    }
    if (c.cardVersion === old.cardVersion) {
      if (JSON.stringify(c) !== JSON.stringify(old) || submitted) {
        phase("conflict");
        return false;
      }
      publish({ ...next, card: c, phase: preflight ? "submitting" : "ready" });
      return true;
    }
    if (c.idempotencyKey === old.idempotencyKey || !validTransition(old, c, submitted)) {
      phase("conflict");
      return false;
    }
    attempted = undefined;
    publish({ ...next, card: c, phase: submitted ? "confirmed" : preflight ? "stale" : "ready" });
    return false;
  }
  async function reconcile() {
    if (busy()) return;
    phase("reconciling");
    try {
      accept(await transport.read());
    } catch {
      phase("failed");
    }
  }
  async function send(expected: Card, intent: Intent, confirmed = false) {
    if (busy() || (state.phase !== "ready" && state.phase !== "confirmed")) return;
    const c = state.card;
    if (expected !== c) {
      phase("stale");
      return;
    }
    intent = {
      action: intent.action,
      value: Array.isArray(intent.value) ? [...intent.value] : intent.value,
    };
    const route = routeFor(state, intent.action);
    if (
      !route ||
      !allowed(c, intent) ||
      Date.parse(c.expiresAt) <= Date.now() ||
      (needsConfirmation(c, intent.action) && !confirmed)
    )
      return;
    phase("submitting");
    try {
      const fresh = await transport.read();
      if (!accept(fresh, undefined, true)) return;
      if (routeFor(state, intent.action) !== route || Date.parse(c.expiresAt) <= Date.now()) {
        phase("stale");
        return;
      }
      const { cardId, cardVersion, idempotencyKey, auditRef } = c;
      const command: Command = {
        action: intent.action,
        value: Array.isArray(intent.value) ? [...intent.value] : intent.value,
        cardId,
        cardVersion,
        idempotencyKey,
        auditRef,
        route,
      };
      if (attempted && JSON.stringify(command) !== JSON.stringify(attempted)) {
        phase("conflict");
        return;
      }
      attempted = command;
      const result = await transport.submit(command);
      if (typeof result === "string") phase(result);
      else accept(result, intent.action);
    } catch {
      phase("failed");
    }
  }
  return {
    get: () => state,
    subscribe: (notify: () => void) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
    send,
    reconcile,
  };
}
export type CardSession = ReturnType<typeof createCardSession>;
