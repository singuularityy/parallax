import { Trans, useLingui } from "@lingui/react/macro";
import { atlasCardFromText, hermesCardFromText } from "@rakazo/chat-ui/agent-card";
import { AtlasCard, HermesCard } from "@rakazo/chat-ui/agent-cards.web";
import type { CalendarEntry } from "@rakazo/contracts";
import { followStream } from "@rakazo/core";
import { darkTokens } from "@rakazo/ui-tokens";
import { Button, toast } from "@rakazo/ui-web";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, Mail, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useSpaceQueries } from "../lib/query/query";
import { spaceChanged } from "../lib/query/space-changes";

const todayWindow = () => {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
};

function latestText(
  snapshot: { messages: Array<{ blocks: Array<{ kind: string; text?: string }> }> } | undefined,
) {
  const message = snapshot?.messages.at(-1);
  return (
    message?.blocks
      .map((block) => (block.kind === "text" ? block.text : "") ?? "")
      .join(" ")
      .trim() || null
  );
}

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
      style={{ background: darkTokens.surfaceAmoled }}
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
            frame.type === "mail" ||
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
  const bots = useQuery(queries.bots.list.queryOptions());
  const calendar = useQuery(queries.calendar.range.queryOptions({ input: todayWindow() }));
  const agents = useQuery(queries.usage.agents.queryOptions());
  const mailboxes = useQuery(queries.mail.mailboxes.queryOptions());
  const mailboxId = mailboxes.data?.[0]?.id;
  const mail = useQuery({
    ...queries.mail.threads.queryOptions({
      input: { ...(mailboxId ? { mailboxId } : {}), folder: "inbox", limit: 10 },
    }),
    enabled: Boolean(mailboxId),
  });
  const named = (bots.data ?? []).filter((bot) => /^(hermes|atlas)$/i.test(bot.name.trim()));
  const snapshots = useQueries({
    queries: named.map((bot) => queries.threads.get.queryOptions({ input: { botId: bot.id } })),
  });
  const hermesIndex = named.findIndex((bot) => /^hermes$/i.test(bot.name.trim()));
  const atlasIndex = named.findIndex((bot) => /^atlas$/i.test(bot.name.trim()));
  const hermes = named[hermesIndex];
  const atlas = named[atlasIndex];
  const events = (calendar.data ?? [])
    .filter((entry: CalendarEntry) => !entry.allDay && new Date(entry.startsAt) >= new Date())
    .slice(0, 4);
  const messages = mail.data?.threads.filter((thread) => thread.unread && !thread.archived) ?? [];
  const message = messages[0];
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
  const text = latestText(hermes ? snapshots[hermesIndex]?.data : undefined);
  const atlasText = latestText(atlas ? snapshots[atlasIndex]?.data : undefined);
  const hermesCard = text ? hermesCardFromText(text) : null;
  const atlasCard = atlasText ? atlasCardFromText(atlasText) : null;
  const archiveMail = () => {
    if (!message || !mailboxId) return Promise.resolve();
    return queries.mail.setThreadState
      .call({ mailboxId, threadId: message.id, archived: true })
      .then(() => mail.refetch())
      .catch(() => toast.error(t`Could not archive message`));
  };
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  return (
    <main dir="rtl" className="h-full overflow-auto p-4 text-foreground sm:p-6">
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
        <Surface title={t`Hermes`} icon={<Mail size={17} />}>
          {hermesCard ? (
            <>
              <HermesCard
                data={hermesCard}
                onReview={() => {
                  if (hermes) window.location.href = `/app/${hermes.id}`;
                }}
                onSchedule={() => {
                  window.location.href = "/app/calendar";
                }}
              />
              {message ? (
                <div
                  className="mt-3 space-y-2 rounded-xl p-3"
                  style={{ background: darkTokens.surfaceElevated }}
                >
                  <p className="font-medium">{message.subject || message.fromName}</p>
                  <p className="line-clamp-2 text-xs opacity-75">{message.snippet}</p>
                  <Button size="sm" variant="ghost" onClick={() => void archiveMail()}>
                    أرشفة البريد
                  </Button>
                </div>
              ) : null}
            </>
          ) : message ? (
            <>
              <p className="font-medium">{message.subject || message.fromName}</p>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{message.snippet}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                <Trans>Email</Trans> · {message.fromName}
              </p>
              <Link className="mt-3 inline-flex items-center gap-1 text-xs" to="/app/mail">
                <Trans>Review message</Trans>
                <ArrowUpRight size={13} />
              </Link>
              <Button size="sm" variant="ghost" onClick={() => void archiveMail()}>
                أرشفة
              </Button>
            </>
          ) : text ? (
            <>
              <p className="line-clamp-3 text-sm">{text}</p>
              <Link
                className="mt-3 inline-flex items-center gap-1 text-xs"
                to={hermes ? `/app/${hermes.id}` : "/app/mail"}
              >
                <Trans>Open Hermes</Trans>
                <ArrowUpRight size={13} />
              </Link>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              <Trans>No pending messages</Trans>
            </p>
          )}
        </Surface>
        <Surface title={t`Atlas`} icon={<Sparkles size={17} />}>
          {atlasCard ? (
            <AtlasCard
              data={atlasCard}
              onFavorite={() =>
                window.localStorage.setItem(`parallax.favorite.${atlasCard.title}`, "1")
              }
              onReminder={() => {
                const candidate = atlasCard.deadline ? new Date(atlasCard.deadline) : null;
                const date =
                  candidate && Number.isFinite(candidate.getTime()) ? candidate : new Date();
                if (!candidate || !Number.isFinite(candidate.getTime()))
                  date.setDate(date.getDate() + 1);
                void queries.calendar.createEntry
                  .call({
                    title: atlasCard.title,
                    startsAt: date.toISOString(),
                    allDay: true,
                    notes: `${atlasCard.organization} · ${atlasCard.track}`,
                  })
                  .then(() => toast.success(t`Reminder added to calendar`))
                  .catch(() => toast.error(t`Could not add reminder`));
              }}
            />
          ) : atlasText ? (
            <>
              <p className="line-clamp-3 text-sm">{atlasText}</p>
              <Link
                className="mt-3 inline-flex items-center gap-1 text-xs"
                to={atlas ? `/app/${atlas.id}` : "/app"}
              >
                <Trans>Open Atlas</Trans>
                <ArrowUpRight size={13} />
              </Link>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              <Trans>No new opportunities</Trans>
            </p>
          )}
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
