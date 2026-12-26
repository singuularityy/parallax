import { useLingui } from "@lingui/react/macro";
import { atlasCardFromText, hermesCardFromText } from "@rakazo/chat-ui/agent-card";
import { darkTokens, mobileRadius } from "@rakazo/ui-tokens";
import { useQueries } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AtlasOpportunityCard, HermesMessageCard } from "../components/cards/agent-cards";
import { rpc } from "../lib/api/api";
import { useSpaceChanges } from "../lib/api/roster-signals";
import { useSideInsets } from "../lib/layout/side-insets";
import { useScreenHeader } from "../lib/navigation/screen-header";
import { refreshRpcQueries, rpcQuery } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";

function todayWindow() {
  const now = new Date();
  return {
    from: new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(),
    to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString(),
  };
}

function latestText(
  snapshot: { messages: Array<{ blocks: Array<{ kind: string; text?: string }> }> } | undefined,
) {
  return (
    snapshot?.messages
      .at(-1)
      ?.blocks.map((block) => (block.kind === "text" ? block.text : "") ?? "")
      .join(" ")
      .trim() || null
  );
}

export default function TodayScreen() {
  const { t, i18n } = useLingui();
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSideInsets();
  const [atlasSaved, setAtlasSaved] = useState(false);
  useScreenHeader({ title: t`Today` });
  useSpaceChanges("runs", () => refreshRpcQueries("usage/agents"), focused, {
    onForeground: false,
  });
  useSpaceChanges("mail", () => refreshRpcQueries("mail/threads"), focused, {
    onForeground: false,
  });
  useSpaceChanges("routines", () => refreshRpcQueries("calendar/range"), focused, {
    onForeground: false,
  });
  useSpaceChanges("meetings", () => refreshRpcQueries("calendar/range"), focused, {
    onForeground: false,
  });
  const bots = useScreenQuery(rpcQuery("bots/list"));
  const calendar = useScreenQuery(rpcQuery("calendar/range", todayWindow()));
  const usage = useScreenQuery(rpcQuery("usage/agents"));
  const mailboxes = useScreenQuery(rpcQuery("mail/mailboxes"));
  const mailboxId = mailboxes.data?.[0]?.id;
  const mail = useScreenQuery(
    rpcQuery("mail/threads", { ...(mailboxId ? { mailboxId } : {}), folder: "inbox", limit: 10 }),
    { enabled: Boolean(mailboxId) },
  );
  const named = useMemo(
    () => (bots.data ?? []).filter((bot) => /^(hermes|atlas)$/i.test(bot.name.trim())),
    [bots.data],
  );
  const snapshots = useQueries({
    queries: named.map((bot) => rpcQuery("threads/get", { botId: bot.id })),
  });
  const hermesIndex = named.findIndex((bot) => /^hermes$/i.test(bot.name.trim()));
  const atlasIndex = named.findIndex((bot) => /^atlas$/i.test(bot.name.trim()));
  const hermes = named[hermesIndex];
  const atlas = named[atlasIndex];
  const eventRows = (calendar.data ?? [])
    .filter((entry) => !entry.allDay && new Date(entry.startsAt) >= new Date())
    .slice(0, 4);
  const unread = mail.data?.threads.find((thread) => thread.unread && !thread.archived);
  const hermesText = latestText(hermes ? snapshots[hermesIndex]?.data : undefined);
  const atlasText = latestText(atlas ? snapshots[atlasIndex]?.data : undefined);
  const hermesCard = hermesText ? hermesCardFromText(hermesText) : null;
  const atlasCard = atlasText ? atlasCardFromText(atlasText) : null;
  useEffect(() => {
    if (!atlasCard) return;
    void SecureStore.getItemAsync(`parallax.favorite.${atlasCard.title}`).then((value) =>
      setAtlasSaved(value === "1"),
    );
  }, [atlasCard?.title]);
  const totals = (usage.data ?? []).reduce(
    (sum, agent) => ({
      tokens: sum.tokens + (agent.totalTokens ?? 0),
      cost: sum.cost + (agent.costUsd ?? 0),
    }),
    { tokens: 0, cost: 0 },
  );
  const tokenKnown = (usage.data ?? []).some((agent) => agent.totalTokens !== null);
  const costKnown = (usage.data ?? []).some((agent) => agent.costUsd !== null);
  const tokenPartial = (usage.data ?? []).some((agent) => agent.partial?.includes("totalTokens"));
  const costPartial = (usage.data ?? []).some((agent) => agent.partial?.includes("costUsd"));
  const date = new Intl.DateTimeFormat(i18n.locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  const time = new Intl.DateTimeFormat(i18n.locale, { hour: "numeric", minute: "2-digit" });

  return (
    <ScrollView
      contentContainerStyle={[
        styles.page,
        { paddingLeft: insets.paddingLeft + 16, paddingRight: insets.paddingRight + 16 },
      ]}
    >
      <Text style={styles.date}>{date}</Text>
      <Card title={t`Upcoming`}>
        {calendar.isPending ? (
          <Text style={styles.muted}>{t`Loading…`}</Text>
        ) : eventRows.length ? (
          eventRows.map((event) => (
            <View key={event.id} style={styles.line}>
              <Text numberOfLines={1} style={styles.body}>
                {event.title}
              </Text>
              <Text style={styles.time} accessibilityLabel={time.format(new Date(event.startsAt))}>
                {time.format(new Date(event.startsAt))}
              </Text>
            </View>
          ))
        ) : (
          <Text style={styles.muted}>{t`No upcoming events`}</Text>
        )}
        <Action label={t`Calendar`} onPress={() => router.push("/calendar")} />
      </Card>
      <Card title={t`Hermes`}>
        {hermesCard ? (
          <>
            <HermesMessageCard data={hermesCard} />
            <Action
              label={t`Review in Hermes`}
              onPress={() =>
                hermes && router.push({ pathname: "/thread", params: { botId: hermes.id } })
              }
            />
            <Action label={t`Add to calendar`} onPress={() => router.push("/calendar")} />
          </>
        ) : unread ? (
          <>
            <Text style={styles.body}>{unread.subject || unread.fromName}</Text>
            <Text style={styles.muted}>{unread.snippet}</Text>
            <Text style={styles.caption}>
              {t`Email`} · {unread.fromName}
            </Text>
            <Action label={t`Review message`} onPress={() => router.push("/mail")} />
            <Action
              label={t`Archive`}
              onPress={() => {
                if (!mailboxId) return;
                void rpc("mail/setThreadState", { mailboxId, threadId: unread.id, archived: true })
                  .then(() => mail.refetch())
                  .catch(() => Alert.alert(t`Could not archive message`, t`Try again.`));
              }}
            />
          </>
        ) : hermesText ? (
          <>
            <Text numberOfLines={4} style={styles.body}>
              {hermesText}
            </Text>
            <Action
              label={t`Open Hermes`}
              onPress={() =>
                hermes && router.push({ pathname: "/thread", params: { botId: hermes.id } })
              }
            />
          </>
        ) : (
          <Text style={styles.muted}>{t`No pending messages`}</Text>
        )}
      </Card>
      <Card title={t`Atlas`}>
        {atlasCard ? (
          <>
            <AtlasOpportunityCard data={atlasCard} />
            <Action
              label={atlasSaved ? t`Saved` : t`Save to favorites`}
              onPress={() => {
                void SecureStore.setItemAsync(`parallax.favorite.${atlasCard.title}`, "1")
                  .then(() => setAtlasSaved(true))
                  .catch(() => Alert.alert(t`Could not save favorite`, t`Try again.`));
              }}
            />
            <Action
              label={t`Add calendar reminder`}
              onPress={() => {
                const candidate = atlasCard.deadline ? new Date(atlasCard.deadline) : null;
                const due =
                  candidate && Number.isFinite(candidate.getTime()) ? candidate : new Date();
                if (!candidate || !Number.isFinite(candidate.getTime()))
                  due.setDate(due.getDate() + 1);
                void rpc("calendar/createEntry", {
                  title: atlasCard.title,
                  startsAt: due.toISOString(),
                  allDay: true,
                  notes: `${atlasCard.organization} · ${atlasCard.track}`,
                })
                  .then(() => Alert.alert(t`Reminder added to calendar`))
                  .catch(() => Alert.alert(t`Could not add reminder`, t`Try again.`));
              }}
            />
          </>
        ) : atlasText ? (
          <>
            <Text numberOfLines={4} style={styles.body}>
              {atlasText}
            </Text>
            <Action
              label={t`Open Atlas`}
              onPress={() =>
                atlas && router.push({ pathname: "/thread", params: { botId: atlas.id } })
              }
            />
          </>
        ) : (
          <Text style={styles.muted}>{t`No new opportunities`}</Text>
        )}
      </Card>
      <Card title={t`Agent usage today`}>
        <Text style={styles.body}>
          {tokenKnown
            ? `${new Intl.NumberFormat(i18n.locale).format(totals.tokens)}${tokenPartial ? "+" : ""}`
            : "—"}{" "}
          {t`tokens`}
        </Text>
        <Text style={styles.muted}>
          {costKnown
            ? `${new Intl.NumberFormat(i18n.locale, { style: "currency", currency: "USD" }).format(totals.cost)}${costPartial ? "+" : ""}`
            : "—"}
        </Text>
      </Card>
    </ScrollView>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && { opacity: 0.65 }]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: darkTokens.surfaceAmoled, paddingTop: 14, paddingBottom: 32, gap: 12 },
  date: { color: darkTokens.mutedForeground, fontSize: 13, marginBottom: 2 },
  card: {
    backgroundColor: darkTokens.surfaceElevated,
    borderRadius: mobileRadius.group,
    padding: 16,
    gap: 9,
  },
  title: { color: darkTokens.foreground, fontSize: 16, fontWeight: "600", marginBottom: 2 },
  body: { color: darkTokens.foreground, fontSize: 15, flexShrink: 1 },
  muted: { color: darkTokens.mutedForeground, fontSize: 13 },
  caption: { color: darkTokens.mutedForeground, fontSize: 12 },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  time: {
    color: darkTokens.mutedForeground,
    fontSize: 13,
    writingDirection: "ltr",
    textAlign: "left",
    fontVariant: ["tabular-nums"],
  },
  action: { alignSelf: "flex-start", paddingVertical: 5 },
  actionText: { color: darkTokens.foreground, fontSize: 13, fontWeight: "600" },
});
