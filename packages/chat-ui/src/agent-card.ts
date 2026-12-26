import type { AgentCardData, AgentCommand, BriefingItem } from "@rakazo/contracts";
import { useState } from "react";

export {
  atlasCardFromText,
  hermesCardFromText,
  parseAgentCard,
  parseAtlasCard,
  parseHermesCard,
} from "@rakazo/contracts";

export function matchingItem(rows: BriefingItem[] | undefined, data: AgentCardData) {
  return rows?.find((row) => JSON.stringify(row.payload) === JSON.stringify(data));
}
export type ActionCardProps = {
  data: AgentCardData;
  item?: BriefingItem;
  act?: (command: AgentCommand) => Promise<unknown>;
};
export function useActionCard({ data, item, act }: ActionCardProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const buttons: { label: string; run: () => Promise<void> }[] = [];
  const notes: string[] = [];
  function add(
    label: string,
    actionType: AgentCommand["actionType"],
    decision?: AgentCommand["decision"],
  ) {
    if (!item || !act || item.archived) return;
    const id = item.id;
    buttons.push({
      label,
      run: async () => {
        setBusy(true);
        setError(false);
        try {
          await act?.({ id, actionType, decision });
        } catch {
          setError(true);
        } finally {
          setBusy(false);
        }
      },
    });
  }
  for (const action of data.actions) {
    switch (action.actionType) {
      case "approval":
        if (action.to) notes.push(`إلى ⁦${action.to}⁩`);
        notes.push(action.draft);
        if (item?.approval === "pending") {
          add(action.to ? "اعتماد وإرسال" : "اعتماد", "approval", "approve");
          add("رفض", "approval", "reject");
        } else if (item?.approval)
          notes.push(
            { approved: "تم الاعتماد", executed: "تم الإرسال", rejected: "مرفوض" }[item.approval],
          );
        break;
      case "calendar_event":
        notes.push(
          `⁦${new Date(action.startsAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}⁩`,
        );
        if (item?.calendarAdded) notes.push("أُضيف للتقويم");
        else add("إضافة للتقويم", action.actionType);
        break;
      case "bookmark":
        if (item?.bookmarked) notes.push("في المفضلة");
        else add("حفظ في المفضلة", action.actionType);
        break;
      case "archive":
        if (item?.archived) notes.push("مؤرشف");
        else add("أرشفة", action.actionType);
        break;
    }
  }
  return { buttons, busy, notes, error };
}
