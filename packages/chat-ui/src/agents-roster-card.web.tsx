// biome-ignore-all lint/correctness/noReactNativeRawText: DOM renderer.
import { darkTokens } from "@rakazo/ui-tokens";
import { Badge, Card, CardContent, CardHeader, CardTitle, cn, Separator } from "@rakazo/ui-web";
import { ArrowDownLeft, GitBranch, ShieldCheck } from "lucide-react";
import type { AgentsRosterPayload, RosterAgentRow } from "./agents-roster";
import { AMOLED_BLACK, DEFAULT_AGENTS_ROSTER_PAYLOAD, VIOLET_ACCENT } from "./agents-roster";

export type AgentsRosterCardProps = {
  payload?: AgentsRosterPayload;
  className?: string;
};

function RosterRow({ agent }: { agent: RosterAgentRow }) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5 py-2.5 first:pt-1 last:pb-1">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: agent.accentColor }}
          />
          <bdi dir="ltr" className="truncate text-body font-medium text-foreground">
            {agent.name}
          </bdi>
          {agent.verifiedGate ? (
            <ShieldCheck
              aria-label="يتطلب وسم تحقق cassini"
              className="size-3.5 shrink-0"
              style={{ color: VIOLET_ACCENT }}
            />
          ) : null}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            className="text-caption border-white/10 bg-white/5 text-foreground"
          >
            {agent.roleBadge}
          </Badge>
          <Badge
            variant="outline"
            className="text-caption"
            style={
              agent.tier === "core"
                ? {
                    borderColor: "rgba(139, 92, 246, 0.45)",
                    backgroundColor: "rgba(139, 92, 246, 0.14)",
                    color: darkTokens.foreground,
                  }
                : {
                    borderColor: "rgba(255, 255, 255, 0.1)",
                    backgroundColor: "rgba(255, 255, 255, 0.03)",
                    color: darkTokens.mutedForeground,
                  }
            }
          >
            <bdi dir="ltr">{agent.hierarchyTag}</bdi>
          </Badge>
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 ps-4">
        <p className="min-w-0 flex-1 text-body-sm text-muted-foreground [overflow-wrap:anywhere]">
          {agent.capability}
        </p>
        <span className="shrink-0 text-caption" style={{ color: darkTokens.faintForeground }}>
          <bdi dir="ltr">{agent.routingNote}</bdi>
        </span>
      </div>
    </li>
  );
}

/**
 * Compact AMOLED matrix/directory card for the Parallax agents hierarchy.
 * Uses logical RTL borders/spacing and wrapping rows to avoid horizontal overflow on mobile.
 */
export function AgentsRosterCard({
  payload = DEFAULT_AGENTS_ROSTER_PAYLOAD,
  className,
}: AgentsRosterCardProps) {
  return (
    <Card
      data-theme="dark"
      dir="rtl"
      className={cn(
        "w-full min-w-0 gap-3 rounded-2xl border border-white/10 py-4 text-foreground ring-0 [overflow-wrap:anywhere]",
        className,
      )}
      style={{ backgroundColor: AMOLED_BLACK }}
    >
      <CardHeader className="gap-1.5 px-4 pb-0">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-body-lg font-semibold">
            <GitBranch
              aria-hidden="true"
              className="size-4 shrink-0"
              style={{ color: VIOLET_ACCENT }}
            />
            <span className="min-w-0 truncate">{payload.title}</span>
          </CardTitle>
          <Badge
            variant="outline"
            className="text-caption max-w-full"
            style={{
              borderColor: "rgba(139, 92, 246, 0.4)",
              backgroundColor: "rgba(139, 92, 246, 0.12)",
              color: darkTokens.foreground,
            }}
          >
            <bdi dir="ltr" className="truncate">
              {payload.schemaTag}
            </bdi>
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex min-w-0 flex-col gap-3 px-4">
        {payload.groups.map((group) => {
          const isCluster = group.tier === "cluster";
          return (
            <section
              key={group.id}
              aria-label={group.title}
              className={cn("min-w-0 rounded-xl border border-white/8 p-3", isCluster && "ms-3")}
              style={{
                backgroundColor: darkTokens.surfaceElevated,
                ...(isCluster
                  ? { borderInlineStartWidth: 2, borderInlineStartColor: VIOLET_ACCENT }
                  : {}),
              }}
            >
              <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  {isCluster ? (
                    <ArrowDownLeft
                      aria-hidden="true"
                      className="size-3.5 shrink-0 rtl:rotate-90"
                      style={{ color: VIOLET_ACCENT }}
                    />
                  ) : null}
                  <span className="min-w-0 truncate text-body-sm font-medium text-foreground">
                    {group.title}
                  </span>
                  <span className="text-caption text-muted-foreground">
                    <bdi dir="ltr">({group.groupTag})</bdi>
                  </span>
                </div>
                <Badge
                  variant="outline"
                  className="text-caption max-w-full border-white/10 bg-white/4 text-muted-foreground"
                >
                  <bdi dir="ltr" className="truncate">
                    {group.routeTag}
                  </bdi>
                </Badge>
              </div>
              <p className="mb-2 text-caption text-muted-foreground">{group.subtitle}</p>
              <Separator className="bg-white/8" />
              <ul className="divide-y divide-white/8">
                {group.agents.map((agent) => (
                  <RosterRow key={agent.id} agent={agent} />
                ))}
              </ul>
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}
