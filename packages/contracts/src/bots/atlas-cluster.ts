import * as z from "zod";
import { BUILTIN_TOOL_NAMES } from "./builtin-tools.js";

export const ATLAS_CLUSTER_GROUP_NAME = "atlas-cluster";
export const ATLAS_LEAD_NAME = "atlas";
export const NEXUS_HUB_NAME = "nexus";
export const ATLAS_VERIFIER_NAME = "cassini";

export const ATLAS_CLUSTER_MEMBERS = ["kepler", "spectra", "voyager", "cassini"] as const;
export type AtlasClusterMemberName = (typeof ATLAS_CLUSTER_MEMBERS)[number];

const clusterMemberSet: ReadonlySet<string> = new Set(ATLAS_CLUSTER_MEMBERS);

export const ATLAS_CLUSTER_ALLOWED_TOOLS = [
  "web_search",
  "web_fetch",
  "browser_navigate",
  "browser_snapshot",
  "list_files",
  "read_file",
  "search_history",
  "read_history",
  "read_meeting_transcript",
  "recall_memory",
  "scratchpad_list",
  "board_tickets",
  "ticket_get",
  "collections",
  "skill_read",
  "list_fleet",
  // Routing tools stay enabled so members can coordinate with cassini inside atlas-cluster
  // and report strictly to atlas; routing guards reject nexus and every other destination.
  "message_bot",
  "handoff_to_bot",
  "post_to_group",
] as const;

const allowedToolSet: ReadonlySet<string> = new Set(ATLAS_CLUSTER_ALLOWED_TOOLS);

/** Derived from the canonical built-in tool registry so new write tools default to disabled. */
export const ATLAS_CLUSTER_DISABLED_TOOLS: readonly string[] = BUILTIN_TOOL_NAMES.filter(
  (name) => !allowedToolSet.has(name),
);

export const ATLAS_CLUSTER_ROUTING_ERRORS = {
  clusterMemberDirect:
    "atlas-cluster members may only message atlas; direct routing to nexus or other bots is blocked.",
  clusterMemberGroup:
    "atlas-cluster members may only hand off or post inside atlas-cluster; route reports to atlas via message_bot.",
  clusterMemberCrossSpace:
    "atlas-cluster members may only route to atlas; cross-space connections are blocked.",
  clusterMembership:
    "atlas-cluster may only contain kepler, spectra, voyager, and cassini; keep atlas in the core group with nexus.",
} as const;

export function normalizeAgentName(name: string): string {
  return name.trim().toLowerCase();
}

export function isAtlasClusterGroupName(name: string): boolean {
  return normalizeAgentName(name) === ATLAS_CLUSTER_GROUP_NAME;
}

export function isAtlasClusterMemberName(name: string): boolean {
  return clusterMemberSet.has(normalizeAgentName(name));
}

const httpUrlSchema = z.url().refine(
  (value) => {
    try {
      const { protocol } = new URL(value);
      return protocol === "https:" || protocol === "http:";
    } catch {
      return false;
    }
  },
  { error: "source_url must use http or https" },
);

export const CassiniVerificationStatusSchema = z.enum(["confirmed", "planned"]);
export type CassiniVerificationStatus = z.infer<typeof CassiniVerificationStatusSchema>;

export const CassiniVerificationSchema = z
  .object({
    verified_by: z.literal(ATLAS_VERIFIER_NAME),
    status: CassiniVerificationStatusSchema,
    confidence: z.number().finite().min(0).max(1),
    source_url: httpUrlSchema,
    verified_at: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();
export type CassiniVerification = z.infer<typeof CassiniVerificationSchema>;

export const AtlasHandoffFindingSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(200),
    summary: z.string().trim().min(1).max(2_000),
    source_agent: z.enum(ATLAS_CLUSTER_MEMBERS),
    status: CassiniVerificationStatusSchema,
    confidence: z.number().finite().min(0).max(1),
    source_url: httpUrlSchema,
    verification: CassiniVerificationSchema,
  })
  .strict()
  .refine(
    (finding) =>
      finding.status === finding.verification.status &&
      finding.confidence === finding.verification.confidence &&
      finding.source_url === finding.verification.source_url,
    { error: "finding verification fields must match Cassini verification metadata" },
  );
export type AtlasHandoffFinding = z.infer<typeof AtlasHandoffFindingSchema>;

export const ATLAS_NEXUS_HANDOFF_SCHEMA_ID = "atlas-nexus-handoff/v1";

export const AtlasNexusHandoffSchema = z
  .object({
    schema: z.literal(ATLAS_NEXUS_HANDOFF_SCHEMA_ID),
    from: z.literal(ATLAS_LEAD_NAME),
    to: z.literal(NEXUS_HUB_NAME),
    summary: z.string().trim().min(1).max(2_000),
    generated_at: z.iso.datetime({ offset: true }),
    verification: CassiniVerificationSchema,
    findings: z.array(AtlasHandoffFindingSchema).min(1).max(50),
  })
  .strict();
export type AtlasNexusHandoff = z.infer<typeof AtlasNexusHandoffSchema>;

const HANDOFF_FENCE_PATTERN =
  /(?:^|\n)`{3}(?:atlas-handoff|json)[ \t]*\r?\n([\s\S]*?)\r?\n`{3}(?:[ \t]*(?:\n|$))/i;

const HANDOFF_HINT =
  'Expected JSON schema "atlas-nexus-handoff/v1" with from="atlas", to="nexus", summary, generated_at (ISO-8601 with offset), verification={verified_by:"cassini", status:"confirmed"|"planned", confidence:0..1, source_url}, and non-empty findings[].';

export function extractAtlasNexusHandoffJson(message: string): string | null {
  const trimmed = message.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) return trimmed;
  const fenced = HANDOFF_FENCE_PATTERN.exec(trimmed);
  return fenced?.[1]?.trim() || null;
}

export function validateAtlasNexusHandoff(
  message: string,
): { ok: true; data: AtlasNexusHandoff } | { ok: false; error: string } {
  const jsonText = extractAtlasNexusHandoffJson(message);
  if (!jsonText) {
    return {
      ok: false,
      error: `atlas-to-nexus handoff rejected: missing Cassini-verified JSON payload. ${HANDOFF_HINT}`,
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      error: `atlas-to-nexus handoff rejected: invalid JSON payload. ${HANDOFF_HINT}`,
    };
  }
  const parsed = AtlasNexusHandoffSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    return {
      ok: false,
      error: `atlas-to-nexus handoff rejected: schema validation failed (${details}). ${HANDOFF_HINT}`,
    };
  }
  return { ok: true, data: parsed.data };
}
