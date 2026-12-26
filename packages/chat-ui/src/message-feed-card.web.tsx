// biome-ignore-all lint/correctness/noReactNativeRawText: DOM renderer.
import { darkTokens } from "@rakazo/ui-tokens";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, cn } from "@rakazo/ui-web";
import {
  EyeOff,
  FileText,
  Image as ImageIcon,
  Link2,
  MessageSquareText,
  Mic,
  Video,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { MessageFeedEntry, MessageFeedMediaChip, MessageFeedPayload } from "./message-feed";
import {
  extractFeedScopes,
  filterFeedEntries,
  mediaChipLabel,
  redactFeedText,
  resolveFeedRailColor,
} from "./message-feed";
import { containsRtlLetter } from "./text-direction";

export type MessageFeedCardProps = {
  payload: MessageFeedPayload;
  /** Enables optional display redaction for emails, phone numbers, and known secret values. */
  redact?: boolean;
  redactValues?: readonly string[];
  /** Show scope filter chips when 2+ scopes exist. */
  showFilters?: boolean;
  emptyLabel?: string;
  className?: string;
};

function MediaGlyph({ kind }: { kind: MessageFeedMediaChip["kind"] }) {
  switch (kind) {
    case "image":
      return <ImageIcon aria-hidden="true" className="size-3 shrink-0" />;
    case "audio":
      return <Mic aria-hidden="true" className="size-3 shrink-0" />;
    case "video":
      return <Video aria-hidden="true" className="size-3 shrink-0" />;
    case "link":
      return <Link2 aria-hidden="true" className="size-3 shrink-0" />;
    default:
      return <FileText aria-hidden="true" className="size-3 shrink-0" />;
  }
}

function FeedRow({
  entry,
  index,
  redact,
  redactValues,
}: {
  entry: MessageFeedEntry;
  index: number;
  redact?: boolean;
  redactValues?: readonly string[];
}) {
  const railColor = resolveFeedRailColor(entry, index);
  const body = redactFeedText(entry.text, { enabled: redact, secretValues: redactValues });
  const textDir = containsRtlLetter(body) ? "rtl" : "auto";

  return (
    <li
      className="relative flex min-w-0 flex-col gap-1.5 border-s-2 ps-3.5 pb-3.5 last:pb-1"
      style={{ borderInlineStartColor: railColor }}
    >
      <span
        aria-hidden="true"
        className="absolute -start-[5px] top-1.5 size-2 rounded-full"
        style={{ backgroundColor: railColor }}
      />

      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-caption">
        <bdi
          dir="ltr"
          className="shrink-0 tabular-nums"
          style={{ color: darkTokens.faintForeground }}
        >
          {entry.timeLabel}
        </bdi>
        <span aria-hidden="true" style={{ color: darkTokens.faintForeground }}>
          ·
        </span>
        <bdi dir="auto" className="min-w-0 truncate font-medium text-foreground">
          {entry.sender}
        </bdi>
        <span aria-hidden="true" style={{ color: darkTokens.faintForeground }}>
          ·
        </span>
        <Badge
          variant="outline"
          className="text-caption max-w-full border-white/10 bg-white/5 text-muted-foreground"
        >
          <bdi dir="auto" className="truncate">
            {entry.scope}
          </bdi>
        </Badge>
      </div>

      <p
        dir={textDir}
        className={cn(
          "min-w-0 text-body-sm whitespace-pre-wrap [overflow-wrap:anywhere]",
          entry.muted ? "text-muted-foreground" : "text-foreground/95",
        )}
      >
        {body}
      </p>

      {entry.media && entry.media.length > 0 ? (
        <div className="flex min-w-0 flex-wrap gap-1.5 pt-0.5">
          {entry.media.map((chip, chipIndex) => (
            <Badge
              key={`${entry.id}-${chip.kind}-${chipIndex}`}
              variant="outline"
              className="text-caption max-w-full gap-1 border-white/10 bg-white/4 text-muted-foreground"
            >
              <MediaGlyph kind={chip.kind} />
              <span className="truncate">{mediaChipLabel(chip)}</span>
            </Badge>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Vertical thread/timeline card for message logs & feeds.
 * Replaces multi-column tables with a single-column RTL accent rail, compact
 * `time · sender · scope` metadata pills, media chips, and optional display redaction.
 */
export function MessageFeedCard({
  payload,
  redact = false,
  redactValues,
  showFilters = true,
  emptyLabel = "لا توجد رسائل في السجل",
  className,
}: MessageFeedCardProps) {
  const scopes = useMemo(() => extractFeedScopes(payload.entries), [payload.entries]);
  const [activeScope, setActiveScope] = useState<string | null>(null);
  const [maskEnabled, setMaskEnabled] = useState(redact);
  const effectiveScope = activeScope && scopes.includes(activeScope) ? activeScope : null;
  const visible = useMemo(
    () => filterFeedEntries(payload.entries, effectiveScope),
    [payload.entries, effectiveScope],
  );

  return (
    <Card
      data-theme="dark"
      dir="rtl"
      className={cn(
        "w-full min-w-0 gap-3 rounded-2xl border border-white/10 py-4 text-foreground ring-0 [overflow-wrap:anywhere]",
        className,
      )}
      style={{ backgroundColor: darkTokens.surfaceAmoled }}
    >
      <CardHeader className="gap-2 px-4 pb-0">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-body-lg font-semibold">
            <MessageSquareText
              aria-hidden="true"
              className="size-4 shrink-0"
              style={{ color: darkTokens.mutedForeground }}
            />
            <span className="min-w-0 truncate">{payload.title}</span>
          </CardTitle>
          <Button
            type="button"
            size="sm"
            variant={maskEnabled ? "secondary" : "ghost"}
            onClick={() => setMaskEnabled((current) => !current)}
            aria-pressed={maskEnabled}
          >
            <EyeOff aria-hidden="true" className="size-3.5" data-icon="inline-start" />
            <span>{maskEnabled ? "مُخفى" : "إخفاء البيانات"}</span>
          </Button>
        </div>

        {showFilters && scopes.length > 1 ? (
          <div className="flex min-w-0 flex-wrap gap-1.5">
            <Button
              type="button"
              size="xs"
              variant={effectiveScope === null ? "secondary" : "ghost"}
              onClick={() => setActiveScope(null)}
            >
              الكل
            </Button>
            {scopes.map((scope) => (
              <Button
                key={scope}
                type="button"
                size="xs"
                variant={effectiveScope === scope ? "secondary" : "ghost"}
                onClick={() => setActiveScope(scope)}
              >
                <bdi dir="auto" className="truncate">
                  {scope}
                </bdi>
              </Button>
            ))}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="flex min-w-0 flex-col px-4">
        {visible.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          <ul className="flex min-w-0 flex-col ps-1">
            {visible.map((entry, index) => (
              <FeedRow
                key={entry.id}
                entry={entry}
                index={index}
                redact={maskEnabled}
                redactValues={redactValues}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
