import { BotMailProvider, connectedContext, notifyApproval } from "@rakazo/adapters";
import type { Actor, BriefingItem } from "@rakazo/contracts";
import { AgentCardSchema, CalendarResults, hasLab } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import { briefingData, connectionIn, createWorkspaceCalendarEntry } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { connectionContext } from "../integrations/connection-flows.js";
import type { RouterContext } from "./context.js";

async function backup(
  { deps }: RouterContext,
  actor: Actor,
  id: string,
  title: string,
  start: string,
  end: string,
) {
  const rows = await deps.prisma.connection.findMany({
    where: {
      ...connectionIn(actor),
      userId: actor.userId,
      status: "connected",
      organizationId: null,
    },
  });
  const context = {
    ...connectionContext(actor, id, AbortSignal.timeout(12000)),
    ...connectedContext(rows),
  };
  const targets = (context.connectedConnections ?? []).flatMap((connection) => {
    const provider = deps.connectors.managed(connection.connectorId)?.calendarProvider;
    return provider?.supportsCalendar(connection) ? [{ connection, provider }] : [];
  });
  if (targets.length !== 1 || !targets[0]) return;
  const { connection, provider } = targets[0];
  const accountId = connection.id;
  const list = await provider.calendar(
    connection,
    { action: "list_calendars", input: { source: "connected", accountId } },
    id,
    context,
  );
  if (list.status !== "ok") return;
  const target = CalendarResults.list_calendars
    .parse(list.data)
    .calendars.find((c) => c.primary && c.writable && c.accountId === accountId);
  if (!target) return;
  const result = await provider.calendar(
    connection,
    {
      action: "create_calendar_event",
      input: {
        calendar: { source: "connected", accountId, calendarId: target.calendarId },
        event: { title, timing: { allDay: false, start, end, timeZone: "UTC" } },
      },
    },
    id,
    context,
  );
  if (result.status !== "ok") throw new Error("Calendar backup unavailable");
}

function view(
  row: Omit<BriefingItem, "payload" | "createdAt" | "approval" | "agent"> & {
    bot: { name: string };
    payload: unknown;
    createdAt: Date;
    approval: string | null;
  },
): BriefingItem {
  return {
    id: row.id,
    messageId: row.messageId,
    botId: row.botId,
    agent: row.bot.name,
    payload: AgentCardSchema.parse(row.payload),
    createdAt: row.createdAt.toISOString(),
    approval: row.approval as BriefingItem["approval"],
    archived: row.archived,
    bookmarked: row.bookmarked,
    calendarAdded: row.calendarAdded,
  };
}
const include = { bot: { select: { name: true } } } as const;
const owner = ({ spaceId, userId }: Actor) => ({ spaceId, userId });
export function briefingRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const db = deps.prisma.agentBriefingItem;
  const notify = async (actor: Actor) => {
    if (deps.events.publishSpaceChange)
      await bestEffort(
        "briefing change",
        deps.events.publishSpaceChange(actor.spaceId, "briefing"),
      );
  };
  return {
    briefing: {
      publish: authed.briefing.publish.handler(async ({ context: { actor }, input }) => {
        const scope = { ...owner(actor), botId: input.botId, sourceKey: `api:${input.key}` };
        if (
          !(await deps.prisma.bot.findFirst({
            where: { ...owner(actor), id: input.botId },
            select: { id: true },
          }))
        )
          throw new ClientError("NOT_FOUND", "Agent not found");
        await db.createMany({
          data: [{ ...scope, ...briefingData(input.payload) }],
          skipDuplicates: true,
        });
        const row = await db.findFirstOrThrow({ where: scope, include });
        void bestEffort("approval push", notifyApproval(deps, row));
        await notify(actor);
        return view(row);
      }),
      list: authed.briefing.list.handler(async ({ context: { actor }, input }) =>
        (
          await db.findMany({
            where: {
              ...owner(actor),
              ...(input.messageId
                ? { messageId: input.messageId }
                : input.saved
                  ? { bookmarked: true }
                  : { archived: false }),
            },
            include,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 50,
            ...(input.before ? { cursor: { id: input.before }, skip: 1 } : {}),
          })
        ).map(view),
      ),
      act: authed.briefing.act.handler(async ({ context, input }) => {
        const { actor } = context;
        const where = { id: input.id, ...owner(actor) };
        const read = async () => {
          const row = await db.findFirst({ where, include });
          if (!row) throw new ClientError("NOT_FOUND", "Item not found");
          return view(row);
        };
        const item = await read();
        const action = item.payload.actions.find((a) => a.actionType === input.actionType);
        if (!action || item.archived) throw new ClientError("BAD_REQUEST", "Action unavailable");
        const requireLab = async (lab: "mail" | "calendar") => {
          if (
            !deps.env?.deploymentLabs?.includes(lab) &&
            !hasLab(await ctx.readUserLabs(actor, context.userLabs), lab)
          )
            throw new ClientError("FORBIDDEN", "Feature disabled");
        };
        switch (action.actionType) {
          case "bookmark":
            await db.updateMany({
              where: { ...where, archived: false },
              data: { bookmarked: true },
            });
            break;
          case "archive":
            await db.updateMany({ where, data: { archived: true } });
            break;
          case "calendar_event": {
            await requireLab("calendar");
            if (item.calendarAdded) return item;
            const endsAt = new Date(Date.parse(action.startsAt) + 1800000).toISOString();
            await createWorkspaceCalendarEntry(
              deps.prisma,
              actor,
              {
                title: item.payload.title,
                startsAt: action.startsAt,
                endsAt,
                status: "planned",
                allDay: false,
              },
              { briefingId: item.id, memberUserId: actor.userId, events: deps.events },
            );
            await bestEffort(
              "calendar backup",
              backup(ctx, actor, item.id, item.payload.title, action.startsAt, endsAt),
            );
            break;
          }
          case "approval": {
            if (!context.sessionId) throw new ClientError("FORBIDDEN", "Sign in to decide");
            if (!input.decision) throw new ClientError("BAD_REQUEST", "Choose approve or reject");
            const send = input.decision === "approve" && action.to && action.mailboxId;
            const provider = new BotMailProvider({
              prisma: deps.prisma,
              email: deps.botEmail,
              inboundEmailDomain: deps.env?.inboundEmailDomain,
            });
            if (send) {
              await requireLab("mail");
              if (
                !(await provider.listMailboxes(actor)).some(
                  (m) => m.id === action.mailboxId && m.botId === item.botId,
                )
              )
                throw new ClientError("FORBIDDEN", "Mailbox unavailable");
            }
            const claim = await db.updateMany({
              where: { ...where, archived: false, approval: "pending" },
              data: { approval: input.decision === "approve" ? "approved" : "rejected" },
            });
            if (!claim.count) return read();
            await notify(actor);
            if (send && action.mailboxId && action.to) {
              await provider.send(actor, {
                mailboxId: action.mailboxId,
                idempotencyKey: `briefing-${item.id}`,
                to: [action.to],
                text: action.draft,
                subject: item.payload.title,
              });
              await db.updateMany({
                where: { ...where, approval: "approved" },
                data: { approval: "executed" },
              });
              await deps.events.publishSpaceChange?.(actor.spaceId, "mail");
            }
            break;
          }
        }
        await notify(actor);
        return read();
      }),
    },
  };
}
