import { useLingui } from "@lingui/react/macro";
import { darkTokens, mobileRadius } from "@rakazo/ui-tokens";
import { useIsFocused, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { BriefingCard } from "../components/cards/briefing-card";
import { isServerReachable, subscribeServerReachable } from "../lib/api/api";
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

export default function TodayScreen() {
  const { t, i18n } = useLingui();
  const router = useRouter();
  const focused = useIsFocused();
  const insets = useSideInsets();
  const online = useSyncExternalStore(subscribeServerReachable, isServerReachable);
  const [saved, setSaved] = useState(false);
  const active = useScreenQuery(rpcQuery("briefing/list", { saved: false }));
  const favorites = useScreenQuery(rpcQuery("briefing/list", { saved: true }));
  const feed = saved ? favorites : active;
  useScreenHeader({ title: t`Today` });
  useSpaceChanges("runs", () => refreshRpcQueries("usage/agents"), focused, {
    onForeground: false,
  });
  useSpaceChanges("routines", () => refreshRpcQueries("calendar/range"), focused, {
    onForeground: false,
  });
  useSpaceChanges("meetings", () => refreshRpcQueries("calendar/range"), focused, {
    onForeground: false,
  });
  const calendar = useScreenQuery(rpcQuery("calendar/range", todayWindow()));
  const usage = useScreenQuery(rpcQuery("usage/agents"));
  const eventRows = (calendar.data ?? [])
    .filter((entry) => !entry.allDay && new Date(entry.startsAt) >= new Date())
    .slice(0, 4);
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
      <Text style={styles.date}>
        {date}
        {!online ? ` · ${t`Offline`}` : ""}
      </Text>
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
      <Card title={t`Briefing`}>
        <Action label={saved ? t`Today` : t`Favorites`} onPress={() => setSaved(!saved)} />
        {feed.isError && !feed.data ? (
          <Action label={t`Retry`} onPress={() => feed.refetch()} />
        ) : feed.data?.length ? (
          feed.data.map((item) => (
            <BriefingCard key={item.id} item={item} readOnly={!online || feed.isError} />
          ))
        ) : (
          <Text style={styles.muted}>{feed.isPending ? t`Loading…` : t`No updates`}</Text>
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
