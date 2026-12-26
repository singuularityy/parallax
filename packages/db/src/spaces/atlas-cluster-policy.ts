import {
  ATLAS_CLUSTER_GROUP_NAME,
  ATLAS_CLUSTER_ROUTING_ERRORS,
  ATLAS_LEAD_NAME,
  isAtlasClusterGroupName,
  isAtlasClusterMemberName,
  NEXUS_HUB_NAME,
  normalizeAgentName,
  validateAtlasNexusHandoff,
} from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { Prisma } from "../database/client.js";

type GroupReader = Pick<Prisma.TransactionClient, "chatGroup">;

export type ActiveAtlasCluster = {
  id: string;
  name: string;
  members: Array<{ botId: string; bot: { id: string; name: string } }>;
};

export type AtlasRoutingDecision = { ok: true } | { ok: false; error: string };

/** Returns the active `atlas-cluster` group in a Space, or null when the policy is not active there. */
export async function loadActiveAtlasCluster(
  db: GroupReader,
  spaceId: string,
): Promise<ActiveAtlasCluster | null> {
  return db.chatGroup.findFirst({
    where: {
      spaceId,
      archivedAt: null,
      name: { equals: ATLAS_CLUSTER_GROUP_NAME, mode: "insensitive" },
    },
    select: {
      id: true,
      name: true,
      members: {
        where: { bot: { archivedAt: null } },
        select: { botId: true, bot: { select: { id: true, name: true } } },
      },
    },
  });
}

export async function atlasClusterMemberIds(db: GroupReader, spaceId: string): Promise<string[]> {
  const cluster = await loadActiveAtlasCluster(db, spaceId);
  return cluster ? cluster.members.map((member) => member.botId) : [];
}

/** Rejects putting atlas, nexus, or any non-cluster bot inside `atlas-cluster`. */
export function assertAtlasClusterGroupRules(
  groupName: string,
  memberNames: readonly string[],
): void {
  if (!isAtlasClusterGroupName(groupName)) return;
  const invalid = memberNames.filter((name) => !isAtlasClusterMemberName(name));
  if (invalid.length > 0) {
    throw new ClientError(
      "BAD_REQUEST",
      `${ATLAS_CLUSTER_ROUTING_ERRORS.clusterMembership} Rejected: ${invalid.join(", ")}.`,
    );
  }
}

export async function isAtlasClusterRestrictedBot(
  db: GroupReader,
  spaceId: string,
  botId: string,
): Promise<boolean> {
  const cluster = await loadActiveAtlasCluster(db, spaceId);
  return Boolean(cluster?.members.some((member) => member.botId === botId));
}

export async function checkAtlasClusterMessagePolicy(
  db: GroupReader,
  spaceId: string,
  sender: { id: string; name: string },
  target: { id: string; name: string },
  message: string,
): Promise<AtlasRoutingDecision> {
  const cluster = await loadActiveAtlasCluster(db, spaceId);
  if (!cluster) return { ok: true };
  if (cluster.members.some((member) => member.botId === sender.id)) {
    return normalizeAgentName(target.name) === ATLAS_LEAD_NAME
      ? { ok: true }
      : { ok: false, error: ATLAS_CLUSTER_ROUTING_ERRORS.clusterMemberDirect };
  }
  if (
    normalizeAgentName(sender.name) === ATLAS_LEAD_NAME &&
    normalizeAgentName(target.name) === NEXUS_HUB_NAME
  ) {
    const validated = validateAtlasNexusHandoff(message);
    return validated.ok ? { ok: true } : { ok: false, error: validated.error };
  }
  return { ok: true };
}

export async function checkAtlasClusterGroupPolicy(
  db: GroupReader,
  spaceId: string,
  sender: { id: string; name: string },
  groupId: string,
  targetMemberNames: readonly string[],
  message: string,
): Promise<AtlasRoutingDecision> {
  const cluster = await loadActiveAtlasCluster(db, spaceId);
  if (!cluster) return { ok: true };
  if (cluster.members.some((member) => member.botId === sender.id)) {
    if (
      groupId !== cluster.id ||
      targetMemberNames.some((name) => normalizeAgentName(name) === NEXUS_HUB_NAME)
    ) {
      return { ok: false, error: ATLAS_CLUSTER_ROUTING_ERRORS.clusterMemberGroup };
    }
    return { ok: true };
  }
  if (
    normalizeAgentName(sender.name) === ATLAS_LEAD_NAME &&
    targetMemberNames.some((name) => normalizeAgentName(name) === NEXUS_HUB_NAME)
  ) {
    const validated = validateAtlasNexusHandoff(message);
    return validated.ok ? { ok: true } : { ok: false, error: validated.error };
  }
  return { ok: true };
}
