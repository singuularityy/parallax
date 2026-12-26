import {
  ATLAS_CLUSTER_ALLOWED_TOOLS,
  ATLAS_CLUSTER_DISABLED_TOOLS,
  ATLAS_CLUSTER_GROUP_NAME,
  ATLAS_CLUSTER_MEMBERS,
  ATLAS_LEAD_NAME,
  ATLAS_NEXUS_HANDOFF_SCHEMA_ID,
  isAtlasClusterGroupName,
  NEXUS_HUB_NAME,
  normalizeAgentName,
  storedDisabledBuiltinTools,
} from "@rakazo/contracts";
import { createGroupRepos, publishRosterChange } from "@rakazo/db";
import type { AdminCommand, AdminContext, AdminResult } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

const DEFAULT_CORE_GROUP_NAME = "Core";

type BotRow = {
  id: string;
  name: string;
  userId: string;
  access: string;
  conversationMode: string;
  disabledBuiltinTools: string[];
  fleetManagement: boolean;
  crossSpaceCommunication: boolean;
  teamChatAmbientEnabled: boolean;
  thread: { id: string } | null;
};

type GroupRow = {
  id: string;
  name: string;
  members: Array<{ botId: string; bot: { id: string; name: string } }>;
};

export type AtlasClusterPlan = {
  spaceId: string;
  spaceName: string;
  ownerUserId: string;
  schema: typeof ATLAS_NEXUS_HANDOFF_SCHEMA_ID;
  agents: Record<
    typeof NEXUS_HUB_NAME | typeof ATLAS_LEAD_NAME | (typeof ATLAS_CLUSTER_MEMBERS)[number],
    { id: string; name: string; conversationMode: string }
  >;
  coreGroup: {
    action: "keep" | "create";
    id: string | null;
    name: string;
    botIds: string[];
  };
  atlasClusterGroup: {
    action: "unchanged" | "create" | "update";
    id: string | null;
    name: string;
    botIds: string[];
    addBotNames: string[];
    removeBotNames: string[];
  };
  scopeUpdates: Array<{
    botId: string;
    name: string;
    addedDisabledTools: string[];
    nextDisabledBuiltinTools: string[];
    fleetManagement: boolean;
    crossSpaceCommunication: boolean;
    teamChatAmbientEnabled: boolean;
    changed: boolean;
  }>;
  warnings: string[];
};

export const atlasClusterWireCommand: AdminCommand = {
  path: ["atlas-cluster", "wire"],
  usage: "<spaceId> [--dry-run]",
  flags: ["dry-run"],
  parse([spaceId, ...extra], flags) {
    if (!spaceId || /\s/.test(spaceId) || extra.length) return null;
    return (context) => wireAtlasCluster(context, spaceId, { dryRun: flags["dry-run"] === true });
  },
};

function resolveUniqueBot(bots: readonly BotRow[], expectedName: string): BotRow {
  const matches = bots.filter((bot) => normalizeAgentName(bot.name) === expectedName);
  if (matches.length === 0) {
    throw new AdminCommandError(`Missing required active agent "${expectedName}" in this Space.`);
  }
  if (matches.length > 1) {
    throw new AdminCommandError(
      `Multiple active agents named "${expectedName}" found (${matches.map((m) => m.id).join(", ")}); resolve duplicates first.`,
    );
  }
  return matches[0]!;
}

/** Computes an idempotent wiring plan without touching the database. */
export function planAtlasClusterWiring(
  space: { id: string; name: string },
  bots: readonly BotRow[],
  groups: readonly GroupRow[],
): AtlasClusterPlan {
  const nexus = resolveUniqueBot(bots, NEXUS_HUB_NAME);
  const atlas = resolveUniqueBot(bots, ATLAS_LEAD_NAME);
  const clusterBots = ATLAS_CLUSTER_MEMBERS.map((name) => resolveUniqueBot(bots, name));
  const clusterBotIds = new Set(clusterBots.map((bot) => bot.id));

  for (const bot of [nexus, atlas, ...clusterBots]) {
    if (bot.access === "selected") {
      throw new AdminCommandError(
        `Agent "${bot.name}" (${bot.id}) has access="selected" and cannot join Space groups.`,
      );
    }
  }
  for (const bot of [nexus, atlas]) {
    if (!bot.thread) {
      throw new AdminCommandError(`Agent "${bot.name}" (${bot.id}) has no chat thread.`);
    }
  }

  for (const group of groups) {
    if (isAtlasClusterGroupName(group.name)) continue;
    const hasNexus = group.members.some((member) => member.botId === nexus.id);
    const leaked = group.members.filter((member) => clusterBotIds.has(member.botId));
    if (hasNexus && leaked.length > 0) {
      throw new AdminCommandError(
        `Group "${group.name}" (${group.id}) mixes nexus with atlas-cluster members (${leaked.map((m) => m.bot.name).join(", ")}); remove them first so no child bypasses atlas.`,
      );
    }
  }

  const coreGroups = groups.filter(
    (group) =>
      !isAtlasClusterGroupName(group.name) &&
      group.members.some((member) => member.botId === nexus.id) &&
      group.members.some((member) => member.botId === atlas.id),
  );
  const existingCore = coreGroups[0] ?? null;

  const matchingClusters = groups.filter((group) => isAtlasClusterGroupName(group.name));
  if (matchingClusters.length > 1) {
    throw new AdminCommandError(
      `Multiple active "${ATLAS_CLUSTER_GROUP_NAME}" groups found (${matchingClusters.map((g) => g.id).join(", ")}); archive duplicates first.`,
    );
  }
  const existingCluster = matchingClusters[0] ?? null;
  const desiredClusterIds = clusterBots.map((bot) => bot.id);
  const existingClusterIds = new Set(existingCluster?.members.map((member) => member.botId) ?? []);
  const addBotNames = clusterBots
    .filter((bot) => !existingClusterIds.has(bot.id))
    .map((bot) => bot.name);
  const removeBotNames = (existingCluster?.members ?? [])
    .filter((member) => !clusterBotIds.has(member.botId))
    .map((member) => member.bot.name);
  const clusterAction = !existingCluster
    ? "create"
    : addBotNames.length > 0 || removeBotNames.length > 0
      ? "update"
      : "unchanged";

  const scopeUpdates = clusterBots.map((bot) => {
    const currentDisabled = new Set(storedDisabledBuiltinTools(bot.disabledBuiltinTools));
    const addedDisabledTools = ATLAS_CLUSTER_DISABLED_TOOLS.filter(
      (tool) => !currentDisabled.has(tool),
    );
    const nextDisabledBuiltinTools = storedDisabledBuiltinTools([
      ...bot.disabledBuiltinTools,
      ...ATLAS_CLUSTER_DISABLED_TOOLS,
    ]);
    const changed =
      addedDisabledTools.length > 0 ||
      bot.fleetManagement ||
      bot.crossSpaceCommunication ||
      bot.teamChatAmbientEnabled;
    return {
      botId: bot.id,
      name: bot.name,
      addedDisabledTools,
      nextDisabledBuiltinTools,
      fleetManagement: false,
      crossSpaceCommunication: false,
      teamChatAmbientEnabled: false,
      changed,
    };
  });

  const warnings: string[] = [];
  if (atlas.conversationMode !== nexus.conversationMode) {
    warnings.push(
      `atlas (${atlas.conversationMode}) and nexus (${nexus.conversationMode}) have different conversationMode values; direct message_bot requires matching modes, while core group handoff_to_bot/post_to_group works in either mode.`,
    );
  }
  if (coreGroups.length > 1) {
    warnings.push(
      `Multiple groups contain both atlas and nexus (${coreGroups.map((g) => g.name).join(", ")}); leaving all of them untouched.`,
    );
  }

  return {
    spaceId: space.id,
    spaceName: space.name,
    ownerUserId: nexus.userId,
    schema: ATLAS_NEXUS_HANDOFF_SCHEMA_ID,
    agents: {
      nexus: { id: nexus.id, name: nexus.name, conversationMode: nexus.conversationMode },
      atlas: { id: atlas.id, name: atlas.name, conversationMode: atlas.conversationMode },
      kepler: {
        id: clusterBots[0]!.id,
        name: clusterBots[0]!.name,
        conversationMode: clusterBots[0]!.conversationMode,
      },
      spectra: {
        id: clusterBots[1]!.id,
        name: clusterBots[1]!.name,
        conversationMode: clusterBots[1]!.conversationMode,
      },
      voyager: {
        id: clusterBots[2]!.id,
        name: clusterBots[2]!.name,
        conversationMode: clusterBots[2]!.conversationMode,
      },
      cassini: {
        id: clusterBots[3]!.id,
        name: clusterBots[3]!.name,
        conversationMode: clusterBots[3]!.conversationMode,
      },
    },
    coreGroup: existingCore
      ? {
          action: "keep",
          id: existingCore.id,
          name: existingCore.name,
          botIds: existingCore.members.map((member) => member.botId),
        }
      : {
          action: "create",
          id: null,
          name: DEFAULT_CORE_GROUP_NAME,
          botIds: [nexus.id, atlas.id],
        },
    atlasClusterGroup: {
      action: clusterAction,
      id: existingCluster?.id ?? null,
      name: existingCluster?.name ?? ATLAS_CLUSTER_GROUP_NAME,
      botIds: desiredClusterIds,
      addBotNames,
      removeBotNames,
    },
    scopeUpdates,
    warnings,
  };
}

function formatPlanText(plan: AtlasClusterPlan, applied: boolean): string {
  const mode = applied ? "Applied" : "Dry run (no changes written)";
  const lines = [
    `${mode} for Space "${plan.spaceName}" (${plan.spaceId})`,
    `Schema: ${plan.schema}`,
    `Core group: ${plan.coreGroup.action} "${plan.coreGroup.name}"${plan.coreGroup.id ? ` (${plan.coreGroup.id})` : ""} [nexus + atlas; atlas stays outside atlas-cluster]`,
    `Cluster group: ${plan.atlasClusterGroup.action} "${plan.atlasClusterGroup.name}"${plan.atlasClusterGroup.id ? ` (${plan.atlasClusterGroup.id})` : ""} [members: ${ATLAS_CLUSTER_MEMBERS.join(", ")}]`,
  ];
  if (plan.atlasClusterGroup.addBotNames.length) {
    lines.push(`  + add: ${plan.atlasClusterGroup.addBotNames.join(", ")}`);
  }
  if (plan.atlasClusterGroup.removeBotNames.length) {
    lines.push(`  - remove: ${plan.atlasClusterGroup.removeBotNames.join(", ")}`);
  }
  lines.push(
    `Read/research allowlist (${ATLAS_CLUSTER_ALLOWED_TOOLS.length} tools): ${ATLAS_CLUSTER_ALLOWED_TOOLS.join(", ")}`,
  );
  for (const update of plan.scopeUpdates) {
    lines.push(
      `  scope ${update.name} (${update.botId}): ${update.changed ? `disable +${update.addedDisabledTools.length} tools, fleetManagement=false, crossSpaceCommunication=false, teamChatAmbientEnabled=false` : "already scoped"}`,
    );
  }
  for (const warning of plan.warnings) lines.push(`Warning: ${warning}`);
  return lines.join("\n");
}

export async function wireAtlasCluster(
  context: Pick<AdminContext, "prisma" | "realtime">,
  spaceId: string,
  options: { dryRun: boolean },
): Promise<AdminResult> {
  const space = await context.prisma.space.findUnique({
    where: { id: spaceId },
    select: { id: true, name: true },
  });
  if (!space) throw new AdminCommandError("No Space has that id");
  const [bots, groups] = await Promise.all([
    context.prisma.bot.findMany({
      where: { spaceId: space.id, archivedAt: null },
      select: {
        id: true,
        name: true,
        userId: true,
        access: true,
        conversationMode: true,
        disabledBuiltinTools: true,
        fleetManagement: true,
        crossSpaceCommunication: true,
        teamChatAmbientEnabled: true,
        thread: { select: { id: true } },
      },
    }),
    context.prisma.chatGroup.findMany({
      where: { spaceId: space.id, archivedAt: null },
      select: {
        id: true,
        name: true,
        members: {
          where: { bot: { archivedAt: null } },
          select: { botId: true, bot: { select: { id: true, name: true } } },
        },
      },
    }),
  ]);

  const plan = planAtlasClusterWiring(space, bots, groups);
  if (options.dryRun) {
    return {
      text: formatPlanText(plan, false),
      json: { dryRun: true, applied: false, ...plan },
    };
  }

  const groupRepos = createGroupRepos(context.prisma);
  const owner = await context.prisma.user.findUnique({
    where: { id: plan.ownerUserId },
    select: { email: true },
  });
  const actor = {
    spaceId: space.id,
    userId: plan.ownerUserId,
    email: owner?.email ?? "",
    isDeploymentOwner: false,
  };
  let changed = false;

  if (plan.coreGroup.action === "create") {
    const created = await groupRepos.createGroup(actor, {
      name: plan.coreGroup.name,
      botIds: plan.coreGroup.botIds,
    });
    plan.coreGroup.id = created.id;
    changed = true;
  }

  if (plan.atlasClusterGroup.action === "create") {
    const created = await groupRepos.createGroup(actor, {
      name: ATLAS_CLUSTER_GROUP_NAME,
      botIds: plan.atlasClusterGroup.botIds,
    });
    plan.atlasClusterGroup.id = created.id;
    changed = true;
  } else if (plan.atlasClusterGroup.action === "update" && plan.atlasClusterGroup.id) {
    await groupRepos.updateGroup(actor, {
      groupId: plan.atlasClusterGroup.id,
      name: ATLAS_CLUSTER_GROUP_NAME,
      botIds: plan.atlasClusterGroup.botIds,
    });
    changed = true;
  }

  for (const update of plan.scopeUpdates) {
    if (!update.changed) continue;
    await context.prisma.bot.update({
      where: { id: update.botId },
      data: {
        disabledBuiltinTools: update.nextDisabledBuiltinTools,
        fleetManagement: false,
        crossSpaceCommunication: false,
        teamChatAmbientEnabled: false,
      },
    });
    changed = true;
  }

  if (changed && context.realtime) {
    await publishRosterChange(
      context.realtime,
      { spaceIds: [space.id] },
      { waitForDelivery: true },
    );
  }

  return {
    text: formatPlanText(plan, true),
    json: { dryRun: false, applied: true, changed, ...plan },
  };
}
