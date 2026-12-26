import { Trans, useLingui } from "@lingui/react/macro";
import type { CalendarEntry } from "@rakazo/contracts";
import { followStream } from "@rakazo/core";
import { darkTokens } from "@rakazo/ui-tokens";
import { Button } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BriefingCard } from "../components/messages/BriefingCard";
import { useSpaceQueries } from "../lib/query/query";
import { spaceChanged } from "../lib/query/space-changes";

const todayWindow = () => {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
};

function Surface({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="min-w-0 rounded-2xl p-4 sm:p-5"
      style={{ background: darkTokens.surfaceElevated }}
    >
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

export function TodayPage() {
  const { t, i18n } = useLingui();
  const locale = i18n.locale;
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  useEffect(
    () =>
      followStream(
        (signal) => queries.notifications.subscribe.call(undefined, { signal }),
        (frame) => {
          if (
            frame.type === "briefing" ||
            frame.type === "runs" ||
            frame.type === "collections" ||
            frame.type === "routines" ||
            frame.type === "meetings" ||
            frame.type === "meetingCalendar"
          ) {
            void spaceChanged(frame.type, queryClient);
          }
        },
      ),
    [queries, queryClient],
  );
  const calendar = useQuery(queries.calendar.range.queryOptions({ input: todayWindow() }));
  const agents = useQuery(queries.usage.agents.queryOptions());
  const [saved, setSaved] = useState(false);
  const feed = useQuery(queries.briefing.list.queryOptions({ input: { saved } }));
  const events = (calendar.data ?? [])
    .filter((entry: CalendarEntry) => !entry.allDay && new Date(entry.startsAt) >= new Date())
    .slice(0, 4);
  const usage = agents.data ?? [];
  const totals = usage.reduce(
    (sum, agent) => ({
      tokens: sum.tokens + (agent.totalTokens ?? 0),
      cost: sum.cost + (agent.costUsd ?? 0),
    }),
    { tokens: 0, cost: 0 },
  );
  const tokenKnown = usage.some((agent) => agent.totalTokens !== null);
  const costKnown = usage.some((agent) => agent.costUsd !== null);
  const tokenPartial = usage.some((agent) => agent.partial?.includes("totalTokens"));
  const costPartial = usage.some((agent) => agent.partial?.includes("costUsd"));
  const time = (entry: CalendarEntry) =>
    new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(
      new Date(entry.startsAt),
    );
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  return (
    <main
      data-theme="dark"
      dir="rtl"
      style={{ background: darkTokens.surfaceAmoled, color: darkTokens.foreground }}
      className="h-full overflow-auto p-4 sm:p-6"
    >
      <header className="mb-5">
        <p className="text-xs text-muted-foreground">{dateLabel}</p>
        <h1 className="text-2xl font-semibold">
          <Trans>Today</Trans>
        </h1>
      </header>
      <div className="grid gap-3 lg:grid-cols-2">
        <Surface title={t`Upcoming`} icon={<CalendarDays size={17} />}>
          {calendar.isPending ? (
            <p className="text-sm text-muted-foreground">
              <Trans>Loading…</Trans>
            </p>
          ) : events.length ? (
            <ul className="space-y-2">
              {events.map((entry) => (
                <li key={entry.id} className="flex min-w-0 items-center justify-between gap-3">
                  <span className="min-w-0 truncate">{entry.title}</span>
                  <bdi dir="ltr" className="shrink-0 text-sm text-muted-foreground">
                    {time(entry)}
                  </bdi>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              <Trans>No upcoming events</Trans>
            </p>
          )}
          <Link
            className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            to="/app/calendar"
          >
            <Trans>Calendar</Trans>
            <ArrowUpRight size={13} />
          </Link>
        </Surface>
        <Surface title={t`Briefing`} icon={<Sparkles size={17} />}>
          <div className="grid gap-3">
            <Button variant="secondary" size="sm" onClick={() => setSaved(!saved)}>
              {saved ? t`Today` : t`Favorites`}
            </Button>
            {feed.isError ? (
              <Button onClick={() => feed.refetch()}>{t`Retry`}</Button>
            ) : feed.isPending ? (
              t`Loading…`
            ) : feed.data.length ? (
              feed.data.map((item) => <BriefingCard key={item.id} item={item} />)
            ) : (
              t`No updates`
            )}
          </div>
        </Surface>
        <Surface title={t`Agent usage today`} icon={<Sparkles size={17} />}>
          <p className="text-lg font-semibold tabular-nums">
            {tokenKnown
              ? `${new Intl.NumberFormat(i18n.locale).format(totals.tokens)}${tokenPartial ? "+" : ""}`
              : "—"}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              <Trans>tokens</Trans>
            </span>
          </p>
          <p className="text-sm text-muted-foreground">
            {costKnown
              ? `${new Intl.NumberFormat(i18n.locale, { style: "currency", currency: "USD" }).format(totals.cost)}${costPartial ? "+" : ""}`
              : "—"}
          </p>
          {usage.length ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {usage.length} <Trans>agents active</Trans>
            </p>
          ) : null}
        </Surface>
      </div>
    </main>
  );
}
