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
