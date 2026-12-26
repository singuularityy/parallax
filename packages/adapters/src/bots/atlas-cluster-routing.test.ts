import {
  assertAtlasClusterGroupRules,
  checkAtlasClusterGroupPolicy,
  checkAtlasClusterMessagePolicy,
  isAtlasClusterRestrictedBot,
} from "@rakazo/db";
import { describe, expect, it } from "vitest";

const cluster = {
  id: "grp-cluster",
  name: "atlas-cluster",
  members: [
    { botId: "b-kepler", bot: { id: "b-kepler", name: "kepler" } },
    { botId: "b-spectra", bot: { id: "b-spectra", name: "spectra" } },
    { botId: "b-voyager", bot: { id: "b-voyager", name: "voyager" } },
    { botId: "b-cassini", bot: { id: "b-cassini", name: "cassini" } },
  ],
};

function dbWith(found: typeof cluster | null) {
  return {
    chatGroup: {
      findFirst: async () => found,
    },
  };
}

const verifiedJson = JSON.stringify({
  schema: "atlas-nexus-handoff/v1",
  from: "atlas",
  to: "nexus",
  summary: "Verified digest",
  generated_at: "2026-12-26T17:00:00+03:00",
  verification: {
    verified_by: "cassini",
    status: "confirmed",
    confidence: 0.9,
    source_url: "https://example.org/verified",
  },
  findings: [
    {
      id: "1",
      title: "Confirmed fact",
      summary: "Checked against primary source.",
      source_agent: "spectra",
      status: "confirmed",
      confidence: 0.9,
      source_url: "https://example.org/verified",
      verification: {
        verified_by: "cassini",
        status: "confirmed",
        confidence: 0.9,
        source_url: "https://example.org/verified",
      },
    },
  ],
});

describe("atlas-cluster routing policy", () => {
  it("leaves spaces without atlas-cluster unaffected", async () => {
    const db = dbWith(null);
    await expect(
      checkAtlasClusterMessagePolicy(
        db as never,
        "space-1",
        { id: "b-kepler", name: "kepler" },
        { id: "b-nexus", name: "nexus" },
        "freeform",
      ),
    ).resolves.toEqual({ ok: true });
    await expect(isAtlasClusterRestrictedBot(db as never, "space-1", "b-kepler")).resolves.toBe(
      false,
    );
  });

  it("rejects placing atlas, nexus, or unknown bots in atlas-cluster", () => {
    expect(() =>
      assertAtlasClusterGroupRules("atlas-cluster", ["kepler", "spectra", "voyager", "cassini"]),
    ).not.toThrow();
    expect(() =>
      assertAtlasClusterGroupRules("atlas-cluster", ["atlas", "kepler", "spectra", "cassini"]),
    ).toThrow(/atlas-cluster/);
    expect(() =>
      assertAtlasClusterGroupRules("Atlas-Cluster", ["nexus", "kepler", "voyager", "cassini"]),
    ).toThrow(/atlas-cluster/);
    expect(() => assertAtlasClusterGroupRules("Core", ["atlas", "nexus"])).not.toThrow();
  });

  it("allows cluster members to route only to atlas and stay inside atlas-cluster", async () => {
    const db = dbWith(cluster);
    for (const member of cluster.members) {
      await expect(
        checkAtlasClusterMessagePolicy(
          db as never,
          "space-1",
          member.bot,
          { id: "b-atlas", name: "atlas" },
          "raw research note",
        ),
      ).resolves.toEqual({ ok: true });
      await expect(
        checkAtlasClusterMessagePolicy(
          db as never,
          "space-1",
          member.bot,
          { id: "b-nexus", name: "nexus" },
          verifiedJson,
        ),
      ).resolves.toMatchObject({ ok: false });
      await expect(
        checkAtlasClusterGroupPolicy(
          db as never,
          "space-1",
          member.bot,
          "grp-core",
          ["atlas", "nexus"],
          verifiedJson,
        ),
      ).resolves.toMatchObject({ ok: false });
      await expect(isAtlasClusterRestrictedBot(db as never, "space-1", member.botId)).resolves.toBe(
        true,
      );
    }
    await expect(
      checkAtlasClusterGroupPolicy(
        db as never,
        "space-1",
        { id: "b-kepler", name: "kepler" },
        "grp-cluster",
        ["cassini"],
        "please verify",
      ),
    ).resolves.toEqual({ ok: true });
  });

  it("requires Cassini-verified handoff JSON before atlas emits to nexus", async () => {
    const db = dbWith(cluster);
    await expect(
      checkAtlasClusterMessagePolicy(
        db as never,
        "space-1",
        { id: "b-atlas", name: "atlas" },
        { id: "b-nexus", name: "nexus" },
        "unverified plain text",
      ),
    ).resolves.toMatchObject({ ok: false });
    await expect(
      checkAtlasClusterMessagePolicy(
        db as never,
        "space-1",
        { id: "b-atlas", name: "atlas" },
        { id: "b-nexus", name: "nexus" },
        verifiedJson,
      ),
    ).resolves.toEqual({ ok: true });
    await expect(
      checkAtlasClusterGroupPolicy(
        db as never,
        "space-1",
        { id: "b-atlas", name: "atlas" },
        "grp-core",
        ["atlas", "nexus"],
        "unverified group post",
      ),
    ).resolves.toMatchObject({ ok: false });
    await expect(
      checkAtlasClusterGroupPolicy(
        db as never,
        "space-1",
        { id: "b-atlas", name: "atlas" },
        "grp-core",
        ["atlas", "nexus"],
        verifiedJson,
      ),
    ).resolves.toEqual({ ok: true });
  });
});
