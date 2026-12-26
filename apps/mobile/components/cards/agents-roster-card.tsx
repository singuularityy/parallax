import type { AgentsRosterPayload, RosterAgentRow } from "@rakazo/chat-ui/agents-roster";
import {
  AMOLED_BLACK,
  DEFAULT_AGENTS_ROSTER_PAYLOAD,
  VIOLET_ACCENT,
} from "@rakazo/chat-ui/agents-roster";
import { darkTokens, mobileRadius } from "@rakazo/ui-tokens";
import { StyleSheet, Text, View } from "react-native";

export type AgentsRosterCardProps = {
  payload?: AgentsRosterPayload;
};

function RosterRow({ agent, isLast }: { agent: RosterAgentRow; isLast: boolean }) {
  return (
    <View style={[styles.row, !isLast && styles.rowDivider]}>
      <View style={styles.rowTop}>
        <View style={styles.identity}>
          <View style={[styles.dot, { backgroundColor: agent.accentColor }]} />
          <Text numberOfLines={1} style={styles.agentName}>
            {agent.name}
          </Text>
          {agent.verifiedGate ? <Text style={styles.gateMark}>●</Text> : null}
        </View>
        <View style={styles.badges}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{agent.roleBadge}</Text>
          </View>
          <View style={[styles.badge, agent.tier === "core" && styles.badgeCore]}>
            <Text
              style={[
                styles.badgeTextLtr,
                agent.tier === "core" ? styles.badgeCoreText : styles.badgeMutedText,
              ]}
            >
              {agent.hierarchyTag}
            </Text>
          </View>
        </View>
      </View>
      <Text style={styles.capability}>{agent.capability}</Text>
      <Text style={styles.routingNote}>{agent.routingNote}</Text>
    </View>
  );
}

/**
 * Compact AMOLED matrix/directory card for the Parallax agents hierarchy on mobile.
 * Wraps cleanly inside RTL layouts without horizontal scrolling or overflow.
 */
export function AgentsRosterCard({
  payload = DEFAULT_AGENTS_ROSTER_PAYLOAD,
}: AgentsRosterCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{payload.title}</Text>
        <View style={[styles.badge, styles.badgeCore]}>
          <Text numberOfLines={1} style={styles.badgeCoreText}>
            {payload.schemaTag}
          </Text>
        </View>
      </View>

      {payload.groups.map((group) => {
        const isCluster = group.tier === "cluster";
        return (
          <View key={group.id} style={[styles.group, isCluster && styles.clusterGroup]}>
            <View style={styles.groupHeader}>
              <View style={styles.groupTitleRow}>
                <Text style={styles.groupTitle}>{group.title}</Text>
                <Text style={styles.groupTag}>({group.groupTag})</Text>
              </View>
              <View style={styles.badge}>
                <Text style={[styles.badgeTextLtr, styles.badgeMutedText]}>{group.routeTag}</Text>
              </View>
            </View>
            <Text style={styles.groupSubtitle}>{group.subtitle}</Text>
            <View style={styles.divider} />
            {group.agents.map((agent, index) => (
              <RosterRow key={agent.id} agent={agent} isLast={index === group.agents.length - 1} />
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    backgroundColor: AMOLED_BLACK,
    borderRadius: mobileRadius.group,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    padding: 14,
    gap: 10,
    direction: "rtl",
  },
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  title: {
    color: darkTokens.foreground,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "right",
    flexShrink: 1,
  },
  group: {
    width: "100%",
    backgroundColor: darkTokens.surfaceElevated,
    borderRadius: mobileRadius.input,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.08)",
    padding: 12,
    gap: 6,
  },
  clusterGroup: {
    marginStart: 10,
    width: undefined,
    borderStartWidth: 2,
    borderStartColor: VIOLET_ACCENT,
  },
  groupHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  groupTitleRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  groupTitle: {
    color: darkTokens.foreground,
    fontSize: 14,
    fontWeight: "600",
    textAlign: "right",
  },
  groupTag: {
    color: darkTokens.mutedForeground,
    fontSize: 12,
    writingDirection: "ltr",
  },
  groupSubtitle: {
    color: darkTokens.mutedForeground,
    fontSize: 12,
    textAlign: "right",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    marginVertical: 2,
  },
  row: {
    paddingVertical: 8,
    gap: 4,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255, 255, 255, 0.08)",
  },
  rowTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  identity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  agentName: {
    color: darkTokens.foreground,
    fontSize: 14,
    fontWeight: "600",
    writingDirection: "ltr",
    flexShrink: 1,
  },
  gateMark: {
    color: VIOLET_ACCENT,
    fontSize: 9,
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 5,
    maxWidth: "100%",
  },
  badge: {
    borderRadius: mobileRadius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.12)",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: "100%",
  },
  badgeCore: {
    borderColor: "rgba(139, 92, 246, 0.45)",
    backgroundColor: "rgba(139, 92, 246, 0.14)",
  },
  badgeText: {
    color: darkTokens.foreground,
    fontSize: 11,
    fontWeight: "500",
  },
  badgeTextLtr: {
    fontSize: 11,
    fontWeight: "500",
    writingDirection: "ltr",
  },
  badgeCoreText: {
    color: darkTokens.foreground,
    fontSize: 11,
    fontWeight: "500",
    writingDirection: "ltr",
  },
  badgeMutedText: {
    color: darkTokens.mutedForeground,
  },
  capability: {
    color: darkTokens.mutedForeground,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
  },
  routingNote: {
    color: darkTokens.faintForeground,
    fontSize: 11,
    writingDirection: "ltr",
    textAlign: "left",
  },
});
