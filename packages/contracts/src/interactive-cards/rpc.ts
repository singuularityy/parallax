import { oc } from "@orpc/contract";
import { cardCommandSchema, cardReadInputSchema, cardSnapshotSchema } from "./backend.js";

export const interactiveCardsRpc = {
  cards: {
    /** Authoritative card state for reconnect reconciliation. Never submits an action. */
    read: oc.input(cardReadInputSchema).output(cardSnapshotSchema),
    /** Applies one validated action with optimistic concurrency and idempotency. */
    submit: oc.input(cardCommandSchema).output(cardSnapshotSchema),
  },
};
