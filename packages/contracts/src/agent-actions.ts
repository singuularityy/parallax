import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "./ids.js";

export type HermesCardData = {
  title: string;
  source: string;
  importance: "low" | "normal" | "high" | "urgent";
  summary: string;
  reply?: string;
  deliveryRule?: string;
};

export type AtlasCardData = {
  title: string;
  organization: string;
  deadline?: string;
  track: string;
  fit: number;
  summary?: string;
};

function cardPayload(text: string, language: "hermes" | "atlas") {
  const escaped = language;
  const match = new RegExp(
    `(?:^|\\n)\\x60{3}${escaped}\\s*\\n([\\s\\S]*?)\\n\\x60{3}(?:\\n|$)`,
    "i",
  ).exec(text);
  return match?.[1] ?? null;
}

const line = (value: unknown, max = 400) =>
  typeof value === "string" && value.trim() && value.trim().length <= max
    ? value.trim()
    : undefined;

export function parseHermesCard(language: string, source: string): HermesCardData | null {
  if (language.toLowerCase() !== "hermes") return null;
  try {
    const value: unknown = JSON.parse(source);
    if (!value || typeof value !== "object") return null;
    const data = value as Record<string, unknown>;
    const title = line(data.title, 160);
    const sourceName = line(data.source, 100);
    const summary = line(data.summary, 1200);
    const importance = data.importance;
    if (
      !title ||
      !sourceName ||
      !summary ||
      !["low", "normal", "high", "urgent"].includes(String(importance))
    )
      return null;
    return {
      title,
      source: sourceName,
      summary,
      importance: importance as HermesCardData["importance"],
      ...(line(data.reply, 1200) ? { reply: line(data.reply, 1200) } : {}),
      ...(line(data.deliveryRule, 400) ? { deliveryRule: line(data.deliveryRule, 400) } : {}),
    };
  } catch {
    return null;
  }
}

export function hermesCardFromText(text: string): HermesCardData | null {
  const payload = cardPayload(text, "hermes");
  return payload ? parseHermesCard("hermes", payload) : null;
}

export function parseAtlasCard(language: string, source: string): AtlasCardData | null {
  if (language.toLowerCase() !== "atlas") return null;
  try {
    const value: unknown = JSON.parse(source);
    if (!value || typeof value !== "object") return null;
    const data = value as Record<string, unknown>;
    const title = line(data.title, 160);
    const organization = line(data.organization, 160);
    const track = line(data.track, 160);
    if (
      !title ||
      !organization ||
      !track ||
      typeof data.fit !== "number" ||
      !Number.isFinite(data.fit) ||
      data.fit < 0 ||
      data.fit > 100
    )
      return null;
    const deadline = line(data.deadline, 80);
    const summary = line(data.summary, 1200);
    return {
      title,
      organization,
      track,
      fit: Math.round(data.fit),
      ...(deadline ? { deadline } : {}),
      ...(summary ? { summary } : {}),
    };
  } catch {
    return null;
  }
}

export function atlasCardFromText(text: string): AtlasCardData | null {
  const payload = cardPayload(text, "atlas");
  return payload ? parseAtlasCard("atlas", payload) : null;
}

const textField = z
  .string()
  .trim()
  .min(1)
  .max(1200)
  .refine((v) => !v.includes("\0"));
const approval = z
  .object({
    actionType: z.literal("approval"),
    draft: textField,
    mailboxId: Id.optional(),
    to: z.email().optional(),
  })
  .refine((v) => Boolean(v.to) === Boolean(v.mailboxId));
export const AgentActionSchema = z.discriminatedUnion("actionType", [
  approval,
  z.object({ actionType: z.literal("calendar_event"), startsAt: z.iso.datetime({ offset: true }) }),
  z.object({ actionType: z.literal("bookmark") }),
  z.object({ actionType: z.literal("archive") }),
]);
export const AgentCardSchema = z.object({
  importance: z.enum(["low", "normal", "high", "urgent"]).optional(),
  title: textField.max(160),
  summary: textField,
  detail: textField.optional(),
  actions: z
    .array(AgentActionSchema)
    .min(1)
    .max(4)
    .refine((a) => new Set(a.map((x) => x.actionType)).size === a.length),
});
export type AgentCardData = z.infer<typeof AgentCardSchema>;
const item = z.object({
  id: Id,
  botId: Id,
  agent: z.string(),
  messageId: Id.nullable(),
  payload: AgentCardSchema,
  createdAt: z.string(),
  approval: z.enum(["pending", "approved", "rejected", "executed"]).nullable(),
  bookmarked: z.boolean(),
  archived: z.boolean(),
  calendarAdded: z.boolean(),
});
export type BriefingItem = z.infer<typeof item>;
const act = z.object({
  id: Id,
  actionType: z.enum(["bookmark", "archive", "calendar_event", "approval"]),
  decision: z.enum(["approve", "reject"]).optional(),
});
export type AgentCommand = z.infer<typeof act>;
export const briefingRpc = {
  briefing: {
    publish: oc
      .input(
        z.object({
          botId: Id,
          key: z
            .string()
            .min(1)
            .max(180)
            .refine((value) => !value.includes("\0")),
          payload: AgentCardSchema,
        }),
      )
      .output(item),
    list: oc
      .input(
        z.object({
          messageId: Id.optional(),
          saved: z.boolean().optional(),
          before: Id.optional(),
        }),
      )
      .output(z.array(item)),
    act: oc.input(act).output(item),
  },
};

export function parseAgentCard(language: string, source: string): AgentCardData | null {
  try {
    if (!["agent-action", "hermes", "atlas"].includes(language.toLowerCase())) return null;
    const raw = JSON.parse(source);
    if (language.toLowerCase() === "agent-action")
      return AgentCardSchema.safeParse(raw).data ?? null;
    const mail = parseHermesCard(language, source);
    const offer = parseAtlasCard(language, source);
    if (!mail && !offer) return null;
    const actions: AgentCardData["actions"] = [
      { actionType: "bookmark" },
      { actionType: "archive" },
    ];
    const date = raw.startsAt ?? offer?.deadline;
    if (
      typeof date === "string" &&
      Number.isFinite(Date.parse(date)) &&
      /^\d{4}-\d\d-\d\d(?:$|T.*(?:Z|[+-]\d\d:\d\d)$)/.test(date)
    )
      actions.unshift({ actionType: "calendar_event", startsAt: new Date(date).toISOString() });
    const draft =
      mail && (mail.deliveryRule || raw.courier === true ? "الدور الأرضي شقة يمين" : mail.reply);
    if (draft)
      actions.unshift({ actionType: "approval", draft, to: raw.to, mailboxId: raw.mailboxId });
    return (
      AgentCardSchema.safeParse(
        mail
          ? {
              title: mail.title,
              importance: mail.importance,
              summary: mail.summary,
              detail: [
                mail.source,
                { urgent: "عاجل", high: "مهم", normal: "عادي", low: "منخفض" }[mail.importance],
              ].join(" · "),
              actions,
            }
          : offer && {
              title: offer.title,
              summary: offer.summary ?? offer.organization,
              detail: [offer.organization, offer.track, `${offer.fit}%`, offer.deadline]
                .filter(Boolean)
                .join(" · "),
              actions,
            },
      ).data ?? null
    );
  } catch {
    return null;
  }
}
