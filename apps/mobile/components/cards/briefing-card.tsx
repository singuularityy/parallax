import { matchingItem } from "@rakazo/chat-ui/agent-card";
import type { AgentCardData, BriefingItem } from "@rakazo/contracts";
import { rpc } from "../../lib/api/api";
import { refreshRpcQueries, rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { ActionCard } from "./agent-cards";
export default function MessageActionCard({
  messageId,
  data,
}: {
  messageId: string;
  data: AgentCardData;
}) {
  const rows = useScreenQuery(rpcQuery("briefing/list", { messageId }));
  const item = matchingItem(rows.data, data);
  return item ? <BriefingCard item={item} /> : <ActionCard data={data} />;
}
export function BriefingCard({ item, readOnly }: { item: BriefingItem; readOnly?: boolean }) {
  if (readOnly) return <ActionCard item={item} data={item.payload} />;
  return (
    <ActionCard
      data={item.payload}
      item={item}
      act={async (command) => {
        try {
          await rpc("briefing/act", command);
        } finally {
          await refreshRpcQueries("briefing/list");
          if (command.actionType === "calendar_event") await refreshRpcQueries("calendar/range");
        }
      }}
    />
  );
}
