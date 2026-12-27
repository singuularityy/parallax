import type { RouterContext } from "./context.js";

export function cardsRoutes(ctx: RouterContext) {
  const { authed, cards } = ctx;
  return {
    cards: {
      read: authed.cards.read.handler(({ context, input }) =>
        cards.read({ actor: context.actor, input }),
      ),
      submit: authed.cards.submit.handler(({ context, input }) =>
        cards.submit({ actor: context.actor, input }),
      ),
    },
  };
}
