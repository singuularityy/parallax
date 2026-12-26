import { createHash } from "node:crypto";
import type { NotificationProvider } from "@rakazo/adapter-kit";
import { AgentCardSchema } from "@rakazo/contracts";
import { wallClock } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";

type Deps = { prisma: PrismaClient; notifications?: NotificationProvider };
type Recipient = { userId: string; spaceId: string };
type Notice = "approval" | "calendar" | "morning";
const copy = {
  approval: ["طلب موافقة مهم", "راجع الطلب في لوحة اليوم"],
  calendar: ["تذكير بموعد", "لديك موعد خلال ١٥ دقيقة"],
  morning: ["النشرة الصباحية", "اطّلع على مواعيدك وتحديثات اليوم"],
} as const;

async function deliver(
  { prisma, notifications }: Deps,
  actor: Recipient,
  kind: Notice,
  source: string,
  signal: AbortSignal,
) {
  if (!notifications || signal.aborted) return;
  const key = createHash("sha256")
    .update(JSON.stringify([kind, source]))
    .digest("hex");
  const claimed =
    await prisma.$executeRaw`INSERT INTO today_push_claims ("userId",key) VALUES (${actor.userId},${key}) ON CONFLICT DO NOTHING`;
  if (!claimed) return;
  const [title, body] = copy[kind];
  try {
    await notifications.send(
      {
        title,
        body,
        kind: kind === "approval" ? "help" : "completion",
        botId: "",
        threadId: key,
        destination: kind === "calendar" ? "/calendar" : "/today",
      },
      { userId: actor.userId, spaceId: actor.spaceId, operationId: key, traceId: key, signal },
    );
  } catch (error) {
    await prisma.$executeRaw`DELETE FROM today_push_claims WHERE "userId"=${actor.userId} AND key=${key}`;
    throw error;
  }
}

export async function notifyApproval(
  deps: Deps,
  item: Recipient & { id: string; payload: unknown; approval: string | null; archived: boolean },
  signal = AbortSignal.timeout(45000),
) {
  if (item.archived || item.approval !== "pending") return;
  const { importance } = AgentCardSchema.parse(item.payload);
  if (importance === "urgent" || importance === "high")
    await deliver(deps, item, "approval", item.id, signal);
}

export function morningDate(now: Date, timezone: string | null) {
  const local = wallClock(now, timezone ?? "Asia/Riyadh");
  return local.slice(11, 13) === "08" ? local.slice(0, 10) : null;
}

export async function sendTodayNotices(deps: Deps, signal: AbortSignal, now = new Date()) {
  const { prisma } = deps;
  const due = await prisma.collectionRecord.findMany({
    where: {
      startsAt: { gt: now, lte: new Date(+now + 15 * 60000) },
      archivedAt: null,
      allDay: false,
      collection: { kind: "calendar", archivedAt: null },
    },
    select: {
      id: true,
      spaceId: true,
      values: true,
      startsAt: true,
      createdByUserId: true,
      createdByBot: { select: { userId: true } },
      collection: { select: { memberUserId: true } },
    },
  });
  const approvals = await prisma.agentBriefingItem.findMany({
    where: { approval: "pending", archived: false, createdAt: { gte: new Date(+now - 3600000) } },
  });
  const readers = await prisma.bot.findMany({
    where: {
      name: { equals: "Nexus", mode: "insensitive" },
      conversationMode: "private",
      archivedAt: null,
    },
    select: { userId: true, spaceId: true },
  });
  const recipients = await prisma.user.findMany({
    where: {
      pushRegistrations: { some: {} },
      id: {
        in: [...readers, ...approvals]
          .map((row) => row.userId)
          .concat(
            due.map(
              (row) =>
                row.collection.memberUserId ??
                row.createdByUserId ??
                row.createdByBot?.userId ??
                "",
            ),
          ),
      },
    },
    select: { id: true, timezone: true },
  });
  const users = new Map(recipients.map((u) => [u.id, u]));
  const work: Promise<unknown>[] = [];
  for (const row of due) {
    const userId = row.collection.memberUserId ?? row.createdByUserId ?? row.createdByBot?.userId;
    if (!userId || !users.has(userId) || !row.startsAt) continue;
    const status = (row.values as { status?: string } | null)?.status;
    if (status === "cancelled" || status === "done") continue;
    const actor = { spaceId: row.spaceId, userId };
    if (await prisma.spaceMember.findFirst({ where: actor, select: { userId: true } }))
      work.push(
        bestEffort(
          "calendar push",
          deliver(deps, actor, "calendar", row.id + row.startsAt.toISOString(), signal),
        ),
      );
  }
  for (const item of approvals)
    if (users.has(item.userId))
      work.push(bestEffort("approval push", notifyApproval(deps, item, signal)));
  for (const reader of readers) {
    const user = users.get(reader.userId);
    const day = user && morningDate(now, user.timezone);
    if (day) work.push(bestEffort("morning push", deliver(deps, reader, "morning", day, signal)));
  }
  await Promise.all(work);
  await prisma.$executeRaw`DELETE FROM today_push_claims WHERE "createdAt"<CURRENT_TIMESTAMP-INTERVAL '3 days'`;
}
