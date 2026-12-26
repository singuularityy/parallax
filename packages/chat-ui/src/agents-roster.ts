import {
  ATLAS_CLUSTER_GROUP_NAME,
  ATLAS_CLUSTER_MEMBERS,
  ATLAS_LEAD_NAME,
  ATLAS_NEXUS_HANDOFF_SCHEMA_ID,
  ATLAS_VERIFIER_NAME,
  NEXUS_HUB_NAME,
} from "@rakazo/contracts";
import { botColors } from "@rakazo/ui-tokens";

export type RosterTier = "core" | "cluster";

export type RosterAgentRow = {
  id: string;
  name: string;
  roleBadge: string;
  tier: RosterTier;
  capability: string;
  accentColor: string;
  hierarchyTag: string;
  routingNote: string;
  verifiedGate?: boolean;
};

export type AgentsRosterGroup = {
  id: string;
  title: string;
  groupTag: string;
  subtitle: string;
  tier: RosterTier;
  routeTag: string;
  agents: readonly RosterAgentRow[];
};

export type AgentsRosterPayload = {
  title: string;
  schemaTag: string;
  groups: readonly AgentsRosterGroup[];
};

export const VIOLET_ACCENT = "#8B5CF6";
export const AMOLED_BLACK = "#000000";

export const DEFAULT_AGENTS_ROSTER_PAYLOAD: AgentsRosterPayload = {
  title: "هيكل الوكلاء والمسؤوليات",
  schemaTag: ATLAS_NEXUS_HANDOFF_SCHEMA_ID,
  groups: [
    {
      id: "core",
      title: "المجموعة الأساسية",
      groupTag: "core",
      subtitle: "طبقة القيادة والتجميع النهائي",
      tier: "core",
      routeTag: `${ATLAS_LEAD_NAME} → ${NEXUS_HUB_NAME}`,
      agents: [
        {
          id: NEXUS_HUB_NAME,
          name: NEXUS_HUB_NAME,
          roleBadge: "المركز",
          tier: "core",
          capability: "يستقبل التقارير الموثّقة فقط ويدير النشرة الصباحية.",
          accentColor: botColors[4],
          hierarchyTag: "core",
          routingNote: `يستلم من ${ATLAS_LEAD_NAME} فقط`,
        },
        {
          id: ATLAS_LEAD_NAME,
          name: ATLAS_LEAD_NAME,
          roleBadge: "قائد النطاق",
          tier: "core",
          capability: `يُجمّع مخرجات ${ATLAS_CLUSTER_GROUP_NAME} ويُصدر تقريراً موحّداً بعد تحقق ${ATLAS_VERIFIER_NAME}.`,
          accentColor: botColors[2],
          hierarchyTag: "core · lead",
          routingNote: `${ATLAS_CLUSTER_GROUP_NAME} → ${ATLAS_LEAD_NAME} → ${NEXUS_HUB_NAME}`,
          verifiedGate: true,
        },
      ],
    },
    {
      id: ATLAS_CLUSTER_GROUP_NAME,
      title: "عنقود البحث والتحقق",
      groupTag: ATLAS_CLUSTER_GROUP_NAME,
      subtitle: "قراءة وبحث فقط — بدون مسار مباشر إلى nexus",
      tier: "cluster",
      routeTag: `${ATLAS_CLUSTER_GROUP_NAME} → ${ATLAS_LEAD_NAME}`,
      agents: [
        {
          id: ATLAS_CLUSTER_MEMBERS[0],
          name: ATLAS_CLUSTER_MEMBERS[0],
          roleBadge: "قراءة / بحث",
          tier: "cluster",
          capability: "رصد وتحليل الفرص والمصادر الأساسية ضمن نطاق القراءة.",
          accentColor: botColors[0],
          hierarchyTag: ATLAS_CLUSTER_GROUP_NAME,
          routingNote: `→ ${ATLAS_LEAD_NAME}`,
        },
        {
          id: ATLAS_CLUSTER_MEMBERS[1],
          name: ATLAS_CLUSTER_MEMBERS[1],
          roleBadge: "قراءة / بحث",
          tier: "cluster",
          capability: "استخراج الأنماط والمقارنات الفنية من الوثائق والويب.",
          accentColor: botColors[1],
          hierarchyTag: ATLAS_CLUSTER_GROUP_NAME,
          routingNote: `→ ${ATLAS_LEAD_NAME}`,
        },
        {
          id: ATLAS_CLUSTER_MEMBERS[2],
          name: ATLAS_CLUSTER_MEMBERS[2],
          roleBadge: "قراءة / بحث",
          tier: "cluster",
          capability: "متابعة الجداول الزمنية والمواعيد والخطط المنشورة.",
          accentColor: botColors[5],
          hierarchyTag: ATLAS_CLUSTER_GROUP_NAME,
          routingNote: `→ ${ATLAS_LEAD_NAME}`,
        },
        {
          id: ATLAS_CLUSTER_MEMBERS[3],
          name: ATLAS_CLUSTER_MEMBERS[3],
          roleBadge: "تحقق",
          tier: "cluster",
          capability: "يضيف وسوم confirmed | planned ودرجة confidence ورابط source_url.",
          accentColor: VIOLET_ACCENT,
          hierarchyTag: `${ATLAS_CLUSTER_GROUP_NAME} · gate`,
          routingNote: `→ ${ATLAS_LEAD_NAME}`,
          verifiedGate: true,
        },
      ],
    },
  ],
};
