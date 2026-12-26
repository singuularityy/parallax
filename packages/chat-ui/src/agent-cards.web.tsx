// biome-ignore-all lint/correctness/noReactNativeRawText: DOM renderer.
import type { AgentCardData } from "@rakazo/contracts";
import { darkTokens } from "@rakazo/ui-tokens";
import { Button } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { createContext } from "react";
import type { ActionCardProps } from "./agent-card";
import { useActionCard } from "./agent-card";
export const ActionRenderer = createContext<((data: AgentCardData) => ReactNode) | null>(null);
export function ActionCard(props: ActionCardProps) {
  const { data, item } = props;
  const { buttons, busy, notes, error } = useActionCard(props);
  return (
    <article
      data-theme="dark"
      dir="rtl"
      className="grid min-w-0 gap-2 rounded-2xl p-4 text-sm [overflow-wrap:anywhere]"
      style={{ background: darkTokens.surfaceAmoled, color: darkTokens.foreground }}
    >
      <small style={{ color: darkTokens.mutedForeground }}>
        {[item?.agent, data.detail].filter(Boolean).join(" · ")}
      </small>
      <strong dir="auto">{data.title}</strong>
      <div dir="auto">{data.summary}</div>
      {notes.map((note, i) => (
        <div key={i} className="whitespace-pre-wrap" style={{ color: darkTokens.mutedForeground }}>
          {note}
        </div>
      ))}
      {buttons.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {buttons.map((b) => (
            <Button key={b.label} size="sm" variant="secondary" disabled={busy} onClick={b.run}>
              {b.label}
            </Button>
          ))}
        </div>
      )}
      {error && <div role="alert">تعذّر تأكيد الإجراء</div>}
    </article>
  );
}
