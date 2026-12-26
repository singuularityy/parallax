import { matchingItem } from "@rakazo/chat-ui/agent-card";
import { ActionCard } from "@rakazo/chat-ui/agent-cards.web";
import type { AgentCardData, BriefingItem } from "@rakazo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
export function MessageActionCard({ messageId, data }: { messageId: string; data: AgentCardData }) {
  const queries = useSpaceQueries();
  const rows = useQuery(queries.briefing.list.queryOptions({ input: { messageId } }));
  const item = matchingItem(rows.data, data);
  return item ? <BriefingCard item={item} /> : <ActionCard data={data} />;
}
export function BriefingCard({ item }: { item: BriefingItem }) {
  const queries = useSpaceQueries();
  const client = useQueryClient();
  return (
    <ActionCard
      data={item.payload}
      item={item}
      act={async (command) => {
        try {
          await queries.briefing.act.call(command);
        } finally {
          await spaceChanged("briefing", client);
          if (command.actionType === "calendar_event") await spaceChanged("collections", client);
        }
      }}
    />
  );
}
