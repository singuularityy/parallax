import { describe, expect, it, vi } from "vitest";
import { planAtlasClusterWiring, wireAtlasCluster } from "./atlas-cluster.js";

function bot(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name,
    userId: "user-1",
    access: "space",
    conversationMode: "shared",
    disabledBuiltinTools: [] as string[],
    fleetManagement: true,
    crossSpaceCommunication: true,
    teamChatAmbientEnabled: true,
    thread: { id: `thread-${id}` },
    ...overrides,
  };
}

describe("atlas-cluster admin wiring", () => {
  it("keeps atlas in core group, removes atlas from atlas-cluster, and writes nothing on dry-run", async () => {
    const bots = [
      bot("b-nexus", "nexus"),
      bot("b-atlas", "atlas"),
      bot("b-kepler", "kepler"),
      bot("b-spectra", "spectra"),
      bot("b-voyager", "voyager"),
      bot("b-cassini", "cassini"),
    ];
    const groups = [
      {
        id: "g-core",
        name: "Core",
        members: [
          { botId: "b-nexus", bot: { id: "b-nexus", name: "nexus" } },
          { botId: "b-atlas", bot: { id: "b-atlas", name: "atlas" } },
        ],
      },
      {
        id: "g-cluster",
        name: "atlas-cluster",
        members: [
          { botId: "b-atlas", bot: { id: "b-atlas", name: "atlas" } },
          { botId: "b-kepler", bot: { id: "b-kepler", name: "kepler" } },
          { botId: "b-spectra", bot: { id: "b-spectra", name: "spectra" } },
        ],
      },
    ];
    const botUpdate = vi.fn();
    const result = await wireAtlasCluster(
      {
        prisma: {
          space: { findUnique: async () => ({ id: "space-1", name: "Main" }) },
          bot: { findMany: async () => bots, update: botUpdate },
          chatGroup: { findMany: async () => groups },
        } as never,
      },
      "space-1",
      { dryRun: true },
    );
    expect(botUpdate).not.toHaveBeenCalled();
    expect(result.json).toMatchObject({
      dryRun: true,
      applied: false,
      schema: "atlas-nexus-handoff/v1",
      coreGroup: { action: "keep", id: "g-core", name: "Core" },
      atlasClusterGroup: {
        action: "update",
        id: "g-cluster",
        botIds: ["b-kepler", "b-spectra", "b-voyager", "b-cassini"],
        addBotNames: ["voyager", "cassini"],
        removeBotNames: ["atlas"],
      },
    });
  });

  it("refuses mixing nexus and atlas-cluster members in the same group", () => {
    const bots = [
      bot("b-nexus", "nexus"),
      bot("b-atlas", "atlas"),
      bot("b-kepler", "kepler"),
      bot("b-spectra", "spectra"),
      bot("b-voyager", "voyager"),
      bot("b-cassini", "cassini"),
    ];
    const groups = [
      {
        id: "g-mixed",
        name: "Core",
        members: [
          { botId: "b-nexus", bot: { id: "b-nexus", name: "nexus" } },
          { botId: "b-atlas", bot: { id: "b-atlas", name: "atlas" } },
          { botId: "b-kepler", bot: { id: "b-kepler", name: "kepler" } },
        ],
      },
    ];
    expect(() => planAtlasClusterWiring({ id: "space-1", name: "Main" }, bots, groups)).toThrow(
      /mixes nexus with atlas-cluster members/,
    );
  });

  it("warns when atlas and nexus have mismatched conversation modes", () => {
    const bots = [
      bot("b-nexus", "nexus", { conversationMode: "private" }),
      bot("b-atlas", "atlas", { conversationMode: "shared" }),
      bot("b-kepler", "kepler"),
      bot("b-spectra", "spectra"),
      bot("b-voyager", "voyager"),
      bot("b-cassini", "cassini"),
    ];
    const plan = planAtlasClusterWiring({ id: "space-1", name: "Main" }, bots, []);
    expect(plan.coreGroup).toMatchObject({ action: "create", botIds: ["b-nexus", "b-atlas"] });
    expect(plan.atlasClusterGroup).toMatchObject({
      action: "create",
      botIds: ["b-kepler", "b-spectra", "b-voyager", "b-cassini"],
    });
    expect(plan.warnings[0]).toMatch(/different conversationMode/);
  });
});
