import type { AgentCardData, MessageBlock } from "@rakazo/contracts";
import { AgentCardSchema, parseAgentCard } from "@rakazo/contracts";
import type { Prisma } from "../database/client.js";
import { atlasClusterMemberIds } from "../spaces/atlas-cluster-policy.js";

export function briefingData(payload: AgentCardData) {
  return {
    payload,
    approval: payload.actions.some((a) => a.actionType === "approval") ? "pending" : null,
  };
}
export async function publishReplyCards(
  tx: Prisma.TransactionClient,
  scope: { threadId: string; botId: string; spaceId: string; userId: string; messageId: string },
  blocks: MessageBlock[],
) {
  const { threadId, ...owner } = scope;
  const cards: AgentCardData[] = [];
  for (const block of blocks) {
    if (block.kind !== "text") continue;
    for (const match of block.text.matchAll(
      /^`{3}([\w-]+)[ \t]*\r?\n([\s\S]*?)\r?\n`{3}[ \t]*\r?$/gm,
    )) {
      const card = parseAgentCard(match[1]!, match[2]!);
      if (card) cards.push(card);
      if (cards.length >= 20) break;
    }
    if (cards.length >= 20) break;
  }
  if (
    !cards.length ||
    !(await tx.thread.findFirst({
      where: {
        id: threadId,
        spaceId: owner.spaceId,
        userId: owner.userId,
        botId: owner.botId,
        bot: { userId: owner.userId },
      },
      select: { id: true },
    }))
  )
    return;
  for (const [index, card] of cards.entries())
    await tx.agentBriefingItem.create({
      data: {
        ...owner,
        sourceKey: `message:${owner.messageId}:${index}`,
        ...briefingData(card),
      },
    });
}
export async function morningItems(
  db: Prisma.TransactionClient,
  owner: { spaceId: string; userId: string },
  reader: string,
) {
  const clusterBotIds = await atlasClusterMemberIds(db, owner.spaceId);
  const rows = await db.agentBriefingItem.findMany({
    where: {
      spaceId: owner.spaceId,
      userId: owner.userId,
      botId: { notIn: [reader, ...clusterBotIds] },
      archived: false,
      OR: [{ approval: "pending" }, { createdAt: { gte: new Date(Date.now() - 86400000) } }],
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return rows.map((row) => {
    const { title, summary, actions } = AgentCardSchema.parse(row.payload);
    return {
      title,
      summary: summary.slice(0, 400),
      approval: row.approval,
      startsAt: actions.find((a) => a.actionType === "calendar_event")?.startsAt,
    };
  });
}
