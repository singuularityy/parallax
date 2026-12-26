import type { AgentsRosterPayload } from "./agents-roster";
import { AgentsRosterCard } from "./agents-roster-card.web";
import type { DailyScheduleCardProps } from "./daily-schedule-card.web";
import { DailyScheduleCard } from "./daily-schedule-card.web";
import type { MessageFeedCardProps } from "./message-feed-card.web";
import { MessageFeedCard } from "./message-feed-card.web";

type RosterCardVariant = {
  variant: "roster";
  payload?: AgentsRosterPayload;
  className?: string;
};

type ScheduleCardVariant = DailyScheduleCardProps & { variant: "schedule" };
type FeedCardVariant = MessageFeedCardProps & { variant: "feed" };

export type ParallaxCardProps = RosterCardVariant | ScheduleCardVariant | FeedCardVariant;

export function ParallaxCard(props: ParallaxCardProps) {
  switch (props.variant) {
    case "roster":
      return <AgentsRosterCard payload={props.payload} className={props.className} />;
    case "schedule":
      return (
        <DailyScheduleCard
          payload={props.payload}
          emptyLabel={props.emptyLabel}
          loading={props.loading}
          loadingLabel={props.loadingLabel}
          footerAction={props.footerAction}
          className={props.className}
        />
      );
    case "feed":
      return (
        <MessageFeedCard
          payload={props.payload}
          redact={props.redact}
          redactValues={props.redactValues}
          showFilters={props.showFilters}
          emptyLabel={props.emptyLabel}
          className={props.className}
        />
      );
  }
}
