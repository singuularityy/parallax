// biome-ignore-all lint/correctness/noReactNativeRawText: DOM renderer.
import { darkTokens } from "@rakazo/ui-tokens";
import {
  Badge,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  cn,
  Separator,
} from "@rakazo/ui-web";
import { AlertTriangle, CalendarClock, CheckCircle2, CircleDashed, Clock } from "lucide-react";
import type { ReactNode } from "react";
import type { DailySchedulePayload, ScheduleBlock, ScheduleConflict } from "./daily-schedule";

export type DailyScheduleCardProps = {
  payload: DailySchedulePayload;
  emptyLabel?: string;
  loading?: boolean;
  loadingLabel?: string;
  footerAction?: ReactNode;
  className?: string;
};

function ConflictBanner({ conflicts }: { conflicts: readonly ScheduleConflict[] }) {
  if (!conflicts.length) return null;
  return (
    <div
      role="alert"
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border px-3 py-2.5"
      style={{
        borderColor: "rgba(219, 148, 30, 0.35)",
        backgroundColor: "rgba(219, 148, 30, 0.1)",
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span
          className="flex min-w-0 items-center gap-1.5 text-label font-semibold"
          style={{ color: darkTokens.warning }}
        >
          <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
          <span>
            {conflicts.length === 1 ? "تعارض زمني مرصود" : `${conflicts.length} تعارضات زمنية`}
          </span>
        </span>
      </div>
      <ul className="flex min-w-0 flex-col gap-1">
        {conflicts.map((conflict) => (
          <li
            key={conflict.id}
            className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-caption text-foreground"
          >
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {conflict.titles.join(" × ")}
            </span>
            <bdi dir="ltr" className="shrink-0 tabular-nums" style={{ color: darkTokens.warning }}>
              {conflict.overlapWindow}
            </bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusBadge({ status }: { status: ScheduleBlock["status"] }) {
  const confirmed = status === "confirmed";
  return (
    <Badge
      variant="outline"
      className="text-caption gap-1"
      style={
        confirmed
          ? {
              borderColor: "rgba(63, 162, 102, 0.4)",
              backgroundColor: "rgba(63, 162, 102, 0.12)",
              color: darkTokens.success,
            }
          : {
              borderColor: "rgba(255, 255, 255, 0.18)",
              borderStyle: "dashed",
              backgroundColor: "rgba(255, 255, 255, 0.03)",
              color: darkTokens.mutedForeground,
            }
      }
    >
      {confirmed ? (
        <CheckCircle2 aria-hidden="true" className="size-3 shrink-0" />
      ) : (
        <CircleDashed aria-hidden="true" className="size-3 shrink-0" />
      )}
      <span>{confirmed ? "مؤكّد" : "مخطّط"}</span>
    </Badge>
  );
}

function TimeBlockRow({ block }: { block: ScheduleBlock }) {
  const confirmed = block.status === "confirmed";
  const railColor = block.conflict
    ? darkTokens.warning
    : confirmed
      ? (block.accentColor ?? darkTokens.success)
      : darkTokens.mutedForeground;

  return (
    <li
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 sm:flex-row sm:items-start sm:gap-3"
      style={{
        backgroundColor: block.conflict ? "rgba(219, 148, 30, 0.05)" : darkTokens.surfaceElevated,
        borderColor: block.conflict ? "rgba(219, 148, 30, 0.3)" : darkTokens.border,
        borderStyle: confirmed ? "solid" : "dashed",
        borderInlineStartWidth: 3,
        borderInlineStartColor: railColor,
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 sm:w-28 sm:flex-col sm:items-start sm:gap-0.5">
        <bdi dir="ltr" className="text-body-sm font-medium tabular-nums text-foreground">
          {block.startLabel}
        </bdi>
        {block.endLabel ? (
          <bdi
            dir="ltr"
            className="text-caption tabular-nums"
            style={{ color: darkTokens.mutedForeground }}
          >
            {block.endLabel}
          </bdi>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span
            dir="auto"
            className={cn(
              "min-w-0 flex-1 text-body font-medium [overflow-wrap:anywhere]",
              confirmed ? "text-foreground" : "text-foreground/90",
            )}
          >
            {block.title}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {block.conflict ? (
              <Badge
                variant="outline"
                className="text-caption"
                style={{
                  borderColor: "rgba(219, 148, 30, 0.45)",
                  backgroundColor: "rgba(219, 148, 30, 0.14)",
                  color: darkTokens.warning,
                }}
              >
                متعارض
              </Badge>
            ) : null}
            <StatusBadge status={block.status} />
          </div>
        </div>
        {block.subtitle ? (
          <p className="min-w-0 text-body-sm text-muted-foreground [overflow-wrap:anywhere]">
            {block.subtitle}
          </p>
        ) : null}
        {block.category ? (
          <span className="text-caption" style={{ color: darkTokens.faintForeground }}>
            {block.category}
          </span>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Time-block stack card for daily schedule & overlaps.
 * Separates confirmed (solid rail/badge) from planned (dashed rail/badge),
 * highlights overlapping sessions in a warning banner, and pins a compact Upcoming footer strip.
 */
export function DailyScheduleCard({
  payload,
  emptyLabel = "لا توجد جلسات مجدولة اليوم",
  loading = false,
  loadingLabel = "جارٍ التحميل…",
  footerAction,
  className,
}: DailyScheduleCardProps) {
  const allConflicts = payload.days.flatMap((day) => day.conflicts);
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
            <CalendarClock
              aria-hidden="true"
              className="size-4 shrink-0"
              style={{ color: darkTokens.foreground }}
            />
            <span className="min-w-0 truncate">{payload.title}</span>
          </CardTitle>
          {allConflicts.length > 0 ? (
            <Badge
              variant="outline"
              className="text-caption"
              style={{
                borderColor: "rgba(219, 148, 30, 0.4)",
                backgroundColor: "rgba(219, 148, 30, 0.12)",
                color: darkTokens.warning,
              }}
            >
              {allConflicts.length} تعارض
            </Badge>
          ) : null}
        </div>
        <ConflictBanner conflicts={allConflicts} />
      </CardHeader>

      <CardContent className="flex min-w-0 flex-col gap-4 px-4">
        {loading ? (
          <p className="text-body-sm text-muted-foreground">{loadingLabel}</p>
        ) : payload.days.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          payload.days.map((day) => (
            <section
              key={day.dateKey}
              aria-label={day.dayLabel}
              className="flex min-w-0 flex-col gap-2"
            >
              <div className="flex min-w-0 items-center justify-between gap-2">
                <h3 className="min-w-0 truncate text-label font-medium text-muted-foreground">
                  {day.dayLabel}
                </h3>
                <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                  {day.blocks.length}
                </span>
              </div>
              <ul className="flex min-w-0 flex-col gap-2">
                {day.blocks.map((block) => (
                  <TimeBlockRow key={block.id} block={block} />
                ))}
              </ul>
            </section>
          ))
        )}
      </CardContent>

      {payload.upcoming.length > 0 || footerAction ? (
        <CardFooter
          className="flex min-w-0 flex-col items-stretch gap-2.5 px-4 py-3"
          style={{
            borderColor: darkTokens.border,
            backgroundColor: darkTokens.surfaceElevated,
          }}
        >
          {payload.upcoming.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
                <Clock aria-hidden="true" className="size-3 shrink-0" />
                <span>القادم</span>
              </span>
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {payload.upcoming.map((item) => (
                  <Badge
                    key={item.id}
                    variant="outline"
                    className="text-caption max-w-full gap-1.5"
                    style={{
                      borderColor: darkTokens.border,
                      borderStyle: item.status === "confirmed" ? "solid" : "dashed",
                      backgroundColor: darkTokens.surfaceAmoled,
                      color: darkTokens.foreground,
                    }}
                  >
                    <bdi
                      dir="ltr"
                      className="shrink-0 tabular-nums"
                      style={{
                        color:
                          item.status === "confirmed"
                            ? darkTokens.success
                            : darkTokens.mutedForeground,
                      }}
                    >
                      {item.timeLabel}
                    </bdi>
                    <span className="truncate">{item.title}</span>
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
          {footerAction ? (
            <>
              {payload.upcoming.length > 0 ? <Separator className="bg-white/8" /> : null}
              <div className="flex items-center justify-end">{footerAction}</div>
            </>
          ) : null}
        </CardFooter>
      ) : null}
    </Card>
  );
}
