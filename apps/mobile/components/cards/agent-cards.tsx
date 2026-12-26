import type { ActionCardProps } from "@rakazo/chat-ui/agent-card";
import { useActionCard } from "@rakazo/chat-ui/agent-card";
import type { AgentCardData } from "@rakazo/contracts";
import { darkTokens as colors, mobileRadius } from "@rakazo/ui-tokens";
import { lazy, Suspense } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

const ConnectedCard = lazy(() => import("./briefing-card"));
export function MessageActionCard(props: { messageId: string; data: AgentCardData }) {
  return (
    <Suspense fallback={<ActionCard data={props.data} />}>
      <ConnectedCard {...props} />
    </Suspense>
  );
}
export function ActionCard(props: ActionCardProps) {
  const { data, item } = props;
  const { buttons, busy, notes, error } = useActionCard(props);
  return (
    <View style={styles.card}>
      <Text style={styles.muted}>{[item?.agent, data.detail].filter(Boolean).join(" · ")}</Text>
      <Text style={styles.title}>{data.title}</Text>
      <Text style={styles.body}>{data.summary}</Text>
      {notes.map((note, i) => (
        <Text key={i} style={styles.muted}>
          {note}
        </Text>
      ))}
      {buttons.map((b) => (
        <Pressable
          accessibilityRole="button"
          key={b.label}
          disabled={busy}
          onPress={b.run}
          style={styles.button}
        >
          <Text style={styles.title}>{b.label}</Text>
        </Pressable>
      ))}
      {error && (
        <Text accessibilityRole="alert" style={styles.body}>
          تعذّر تأكيد الإجراء
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceAmoled,
    borderRadius: mobileRadius.group,
    padding: 14,
    gap: 9,
    direction: "rtl",
  },
  title: { color: colors.foreground, fontSize: 16, fontWeight: "600", textAlign: "right" },
  body: { color: colors.foreground, fontSize: 15, textAlign: "right" },
  muted: { color: colors.mutedForeground, fontSize: 13, textAlign: "right" },
  button: {
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceElevated,
  },
});
