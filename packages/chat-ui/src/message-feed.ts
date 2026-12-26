import { redactSecrets } from "@rakazo/core";
import { botColors, darkTokens } from "@rakazo/ui-tokens";

export type MessageFeedMediaKind = "image" | "file" | "audio" | "video" | "link";

export type MessageFeedMediaChip = {
  kind: MessageFeedMediaKind;
  label?: string;
};

export type MessageFeedEntry = {
  id: string;
  timeLabel: string;
  sender: string;
  scope: string;
  text: string;
  media?: readonly MessageFeedMediaChip[];
  accentColor?: string;
  muted?: boolean;
};

export type MessageFeedPayload = {
  title: string;
  entries: readonly MessageFeedEntry[];
};

const DEFAULT_MEDIA_LABELS: Record<MessageFeedMediaKind, string> = {
  image: "[صورة]",
  file: "[ملف]",
  audio: "[صوت]",
  video: "[فيديو]",
  link: "[رابط]",
};

export function mediaChipLabel(chip: MessageFeedMediaChip): string {
  const custom = chip.label?.trim();
  if (!custom) return DEFAULT_MEDIA_LABELS[chip.kind];
  return custom.startsWith("[") && custom.endsWith("]") ? custom : `[${custom}]`;
}

/**
 * Optional display-level redaction reusing `@rakazo/core`'s `redactSecrets` for known values
 * plus conservative masking of email addresses and long digit sequences when `enabled` is true.
 */
export function redactFeedText(
  text: string,
  options: { enabled?: boolean; secretValues?: readonly string[] } = {},
): string {
  const afterSecrets =
    options.secretValues && options.secretValues.length > 0
      ? redactSecrets(text, options.secretValues)
      : text;
  if (!options.enabled) return afterSecrets;
  return afterSecrets
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted-email]")
    .replace(/(?<!\d)\+?\d[\d\s-]{7,}\d(?!\d)/g, "[redacted-number]");
}

/** Derives distinct scopes for lightweight client-side filter chips. */
export function extractFeedScopes(entries: readonly MessageFeedEntry[]): string[] {
  const seen = new Set<string>();
  for (const entry of entries) {
    const scope = entry.scope.trim();
    if (scope) seen.add(scope);
  }
  return [...seen];
}

export function filterFeedEntries(
  entries: readonly MessageFeedEntry[],
  activeScope: string | null,
): MessageFeedEntry[] {
  if (!activeScope) return [...entries];
  return entries.filter((entry) => entry.scope.trim() === activeScope);
}

/** Resolves a calm semantic accent for the RTL start-side rail per sender/entry. */
export function resolveFeedRailColor(entry: MessageFeedEntry, index: number): string {
  if (entry.accentColor) return entry.accentColor;
  if (entry.muted) return darkTokens.mutedForeground;
  return botColors[index % botColors.length] ?? darkTokens.foreground;
}
