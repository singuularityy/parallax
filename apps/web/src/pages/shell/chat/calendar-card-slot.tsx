import type { BotAvatarSet } from "@rakazo/contracts";
import type { ChildBotBlock } from "@rakazo/core";
import type { ReactNode } from "react";
import type { CalendarAgentProfile } from "../../../components/messages/CalendarCard";
import { CalendarCard, parseCalendarEvent } from "../../../components/messages/CalendarCard";

type BotProfileInput = {
  color: string;
  avatarSet?: BotAvatarSet;
};

/** Build a lookup map of agent ids and names to their shared server `BotAvatar` profiles. */
export function buildCalendarAgentProfiles({
  botId,
  speakerName,
  speakerBot,
  mentions,
  peerBot,
}: {
  botId?: string;
  speakerName?: string;
  speakerBot?: BotProfileInput;
  mentions?: readonly ChildBotBlock[];
  peerBot?: (id: string) => BotProfileInput | undefined;
}): Record<string, CalendarAgentProfile> | undefined {
  const map: Record<string, CalendarAgentProfile> = {};
  const add = (
    id: string | undefined,
    name: string | undefined,
    bot: BotProfileInput | undefined,
  ) => {
    if (!bot) return;
    const profile: CalendarAgentProfile = { id, color: bot.color, avatarSet: bot.avatarSet };
    if (id) map[id] = profile;
    if (name) {
      map[name] = profile;
      map[name.trim().toLowerCase()] = profile;
    }
  };
  add(botId, speakerName, speakerBot);
  for (const bot of mentions ?? []) add(bot.botId, bot.name, peerBot?.(bot.botId));
  return Object.keys(map).length > 0 ? map : undefined;
}

/**
 * Renders a bot text block as an interactive `CalendarCard` when it contains a valid
 * standalone calendar JSON payload; otherwise returns `null`.
 */
export function CalendarCardSlot({
  text,
  agentProfiles,
  quoteMessageId,
  wrapped = false,
  hoverActions,
}: {
  text: string;
  agentProfiles?: Record<string, CalendarAgentProfile>;
  quoteMessageId?: string;
  wrapped?: boolean;
  hoverActions?: ReactNode;
}) {
  const calendarEvent = parseCalendarEvent(text);
  if (!calendarEvent) return null;

  if (wrapped) {
    return (
      <div
        data-quote-message-id={quoteMessageId}
        className="relative flex w-full max-w-full justify-start [@media(hover:none)]:flex-wrap"
      >
        <CalendarCard event={calendarEvent} agentProfiles={agentProfiles} />
        {hoverActions}
      </div>
    );
  }

  return (
    <div data-quote-message-id={quoteMessageId}>
      <CalendarCard event={calendarEvent} agentProfiles={agentProfiles} />
    </div>
  );
}
