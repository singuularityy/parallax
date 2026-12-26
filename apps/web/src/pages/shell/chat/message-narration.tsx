import { ChatMarkdown } from "@rakazo/chat-ui/web";
import type { MessageBlock, ThreadMessage } from "@rakazo/contracts";
import type { ReactNode } from "react";
import type { CalendarAgentProfile } from "../../../components/messages/CalendarCard";
import { parseCalendarEvent } from "../../../components/messages/CalendarCard";
import { ChatBubble } from "../../../components/messages/ChatBubble";
import {
  LIVE_TOOL_STEP_WINDOW,
  ThinkingDisclosure,
  ToolActivityDisclosure,
  ToolOnlyNarration,
  ToolSteps,
} from "../../../components/messages/ToolActivityDisclosure";
import { isToolOnlyNarration, toolStepCount } from "../../../lib/chat/tool-activity-view";
import { CalendarCardSlot } from "./calendar-card-slot";

/** Renders a narration turn (tool-only activity or a compact bot bubble with text/thinking/steps). */
export function NarrationMessageContent({
  message,
  visibleBlocks,
  showToolActivity,
  isLive,
  quoteMessageId,
  calendarAgentProfiles,
  messageContext,
  hoverActions,
  pageCards,
  renderMention,
  openPage,
}: {
  message: ThreadMessage;
  visibleBlocks: readonly MessageBlock[];
  showToolActivity: boolean;
  isLive: boolean;
  quoteMessageId?: string;
  calendarAgentProfiles?: Record<string, CalendarAgentProfile>;
  messageContext: ReactNode;
  hoverActions: ReactNode;
  pageCards: ReactNode;
  renderMention: (id: string) => ReactNode;
  openPage?: (pageId: string) => void;
}) {
  if (visibleBlocks.length === 0) return null;
  if (isToolOnlyNarration(message.blocks, showToolActivity)) {
    return (
      <>
        {messageContext}
        <div className="relative">
          <ToolOnlyNarration message={message} blocks={[...visibleBlocks]} live={isLive} />
          {hoverActions}
        </div>
      </>
    );
  }
  return (
    <>
      {messageContext}
      <div className="relative w-fit max-w-full [@media(hover:none)]:w-full">
        <div className="flex w-fit max-w-full justify-start [@media(hover:none)]:w-full">
          <ChatBubble speaker="bot" className="space-y-2.5">
            {visibleBlocks.map((block, i) => {
              if (block.kind === "thinking") {
                return (
                  <ThinkingDisclosure
                    key={i}
                    text={block.text}
                    live={isLive && i === visibleBlocks.length - 1}
                  />
                );
              }
              if (block.kind === "steps") {
                return (
                  <ToolActivityDisclosure
                    key={i}
                    live={isLive}
                    stepCount={toolStepCount(block.steps)}
                    durationMs={block.durationMs}
                  >
                    <ToolSteps
                      message={isLive ? undefined : message}
                      steps={block.steps}
                      currentIndex={isLive ? block.steps.length - 1 : undefined}
                      limit={isLive ? LIVE_TOOL_STEP_WINDOW : undefined}
                    />
                  </ToolActivityDisclosure>
                );
              }
              if (block.kind === "text" || block.kind === "progress") {
                if (block.kind === "text" && parseCalendarEvent(block.text)) {
                  return (
                    <CalendarCardSlot
                      key={i}
                      text={block.text}
                      agentProfiles={calendarAgentProfiles}
                      quoteMessageId={quoteMessageId}
                    />
                  );
                }
                return (
                  <div
                    key={i}
                    data-quote-message-id={block.kind === "text" ? quoteMessageId : undefined}
                  >
                    <ChatMarkdown
                      streaming={block.kind === "progress"}
                      renderMention={renderMention}
                      onOpenPage={openPage}
                    >
                      {block.text}
                    </ChatMarkdown>
                  </div>
                );
              }
              return null;
            })}
          </ChatBubble>
        </div>
        {hoverActions}
      </div>
      {pageCards}
    </>
  );
}
