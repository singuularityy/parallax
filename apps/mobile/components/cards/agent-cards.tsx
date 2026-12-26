import type { AtlasCardData, HermesCardData } from "@rakazo/chat-ui/agent-card";
import { darkTokens, mobileRadius } from "@rakazo/ui-tokens";
import { StyleSheet, Text, View } from "react-native";

export function HermesMessageCard({ data }: { data: HermesCardData }) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.title}>{data.title}</Text>
        <Text style={styles.badge}>{importanceLabel(data.importance)}</Text>
      </View>
      <Text style={styles.caption}>{data.source}</Text>
      <Text style={styles.body}>{data.summary}</Text>
      {data.reply ? <Text style={styles.reply}>{data.reply}</Text> : null}
      {data.deliveryRule ? <Text style={styles.caption}>{data.deliveryRule}</Text> : null}
    </View>
  );
}

export function AtlasOpportunityCard({ data }: { data: AtlasCardData }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{data.title}</Text>
      <Text style={styles.caption}>{data.organization}</Text>
      <View style={styles.facts}>
        <Fact label="الموعد النهائي" value={data.deadline ?? "غير محدد"} />
        <Fact label="التخصص / المسار" value={data.track} />
        <Fact label="نسبة الملاءمة" value={`${data.fit}٪`} />
      </View>
      {data.summary ? <Text style={styles.body}>{data.summary}</Text> : null}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.caption}>{label}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
  );
}

function importanceLabel(value: HermesCardData["importance"]) {
  return value === "urgent"
    ? "عاجل"
    : value === "high"
      ? "مرتفع"
      : value === "normal"
        ? "عادي"
        : "منخفض";
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: darkTokens.surfaceAmoled,
    borderRadius: mobileRadius.card,
    padding: 14,
    gap: 8,
    marginVertical: 6,
  },
  row: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 },
  title: { color: darkTokens.foreground, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  badge: {
    color: darkTokens.foreground,
    backgroundColor: darkTokens.surfaceElevated,
    overflow: "hidden",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 11,
  },
  caption: { color: darkTokens.mutedForeground, fontSize: 12 },
  body: { color: darkTokens.foreground, fontSize: 14 },
  reply: {
    color: darkTokens.foreground,
    fontSize: 13,
    padding: 10,
    borderRadius: mobileRadius.input,
    backgroundColor: darkTokens.surfaceElevated,
  },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  fact: { flexGrow: 1, flexBasis: "40%", gap: 2 },
});
