import { describe, expect, it } from "vitest";
import {
  ATLAS_CLUSTER_ALLOWED_TOOLS,
  ATLAS_CLUSTER_DISABLED_TOOLS,
  ATLAS_CLUSTER_MEMBERS,
  validateAtlasNexusHandoff,
} from "./atlas-cluster.js";
import { DisabledBuiltinToolsSchema } from "./builtin-tools.js";

function validHandoff() {
  return {
    schema: "atlas-nexus-handoff/v1",
    from: "atlas",
    to: "nexus",
    summary: "Consolidated verified research summary from atlas-cluster.",
    generated_at: "2026-12-26T17:00:00+03:00",
    verification: {
      verified_by: "cassini",
      status: "confirmed",
      confidence: 0.92,
      source_url: "https://example.org/report",
      verified_at: "2026-12-26T16:58:00+03:00",
    },
    findings: [
      {
        id: "f-1",
        title: "Milestone confirmed",
        summary: "Official schedule confirms release window.",
        source_agent: "kepler",
        status: "confirmed",
        confidence: 0.92,
        source_url: "https://example.org/report",
        verification: {
          verified_by: "cassini",
          status: "confirmed",
          confidence: 0.92,
          source_url: "https://example.org/report",
        },
      },
      {
        id: "f-2",
        title: "Planned follow-up",
        summary: "Next review cycle is scheduled.",
        source_agent: "voyager",
        status: "planned",
        confidence: 0.7,
        source_url: "https://example.org/roadmap",
        verification: {
          verified_by: "cassini",
          status: "planned",
          confidence: 0.7,
          source_url: "https://example.org/roadmap",
        },
      },
    ],
  };
}

describe("atlas-cluster contract", () => {
  it("keeps cluster members scoped to read/research and internal routing only", () => {
    expect(ATLAS_CLUSTER_MEMBERS).toEqual(["kepler", "spectra", "voyager", "cassini"]);
    expect(DisabledBuiltinToolsSchema.safeParse(ATLAS_CLUSTER_DISABLED_TOOLS).success).toBe(true);
    for (const writeTool of [
      "write_file",
      "shell",
      "sandbox",
      "computer_act",
      "browser_act",
      "send_email",
      "delete_email",
      "spawn_bot",
      "archive_bot",
      "update_bot",
      "create_group",
      "update_group",
      "message_user",
      "message_agent",
      "connect_agent",
      "service_call",
      "paid_request",
    ]) {
      expect(ATLAS_CLUSTER_DISABLED_TOOLS).toContain(writeTool);
      expect(ATLAS_CLUSTER_ALLOWED_TOOLS).not.toContain(writeTool);
    }
    expect(ATLAS_CLUSTER_ALLOWED_TOOLS).toContain("web_search");
    expect(ATLAS_CLUSTER_ALLOWED_TOOLS).toContain("web_fetch");
    expect(ATLAS_CLUSTER_ALLOWED_TOOLS).toContain("read_file");
    expect(ATLAS_CLUSTER_ALLOWED_TOOLS).toContain("message_bot");
  });

  it("accepts raw and fenced Cassini-verified handoff JSON", () => {
    const payload = validHandoff();
    expect(validateAtlasNexusHandoff(JSON.stringify(payload))).toMatchObject({ ok: true });
    expect(
      validateAtlasNexusHandoff(
        `Consolidated report\n\n\`\`\`atlas-handoff\n${JSON.stringify(payload)}\n\`\`\``,
      ),
    ).toMatchObject({ ok: true });
    expect(
      validateAtlasNexusHandoff(`\`\`\`json\n${JSON.stringify(payload)}\n\`\`\``),
    ).toMatchObject({ ok: true });
  });

  it("rejects missing, invalid, unverified, or mismatched handoff payloads", () => {
    expect(validateAtlasNexusHandoff("plain summary without JSON")).toMatchObject({ ok: false });
    expect(validateAtlasNexusHandoff("{not-json")).toMatchObject({ ok: false });

    const base = validHandoff();
    const notCassini = { ...base, verification: { ...base.verification, verified_by: "kepler" } };
    expect(validateAtlasNexusHandoff(JSON.stringify(notCassini))).toMatchObject({ ok: false });

    const badStatus = { ...base, verification: { ...base.verification, status: "rumor" } };
    expect(validateAtlasNexusHandoff(JSON.stringify(badStatus))).toMatchObject({ ok: false });

    const badConfidence = validHandoff();
    badConfidence.findings[0]!.confidence = 1.5;
    expect(validateAtlasNexusHandoff(JSON.stringify(badConfidence))).toMatchObject({ ok: false });

    const badUrl = validHandoff();
    badUrl.findings[0]!.source_url = "javascript:alert(1)";
    badUrl.findings[0]!.verification.source_url = "javascript:alert(1)";
    expect(validateAtlasNexusHandoff(JSON.stringify(badUrl))).toMatchObject({ ok: false });

    const mismatchedTag = validHandoff();
    mismatchedTag.findings[0]!.status = "planned";
    expect(validateAtlasNexusHandoff(JSON.stringify(mismatchedTag))).toMatchObject({ ok: false });
  });
});
