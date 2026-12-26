import { useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, ThreadMessage } from "@rakazo/contracts";
import type { UserMentionTarget } from "@rakazo/core";
import { accountDisplay, botNameColor, messageAuthorName } from "@rakazo/core";
import { BotAvatar, cn } from "@rakazo/ui-web";
import { Users } from "lucide-react";
import type { ReactNode } from "react";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { AvatarDownloadMenu } from "../bots/avatar-download-menu";
import { ReplyLine } from "./chat-context";
import { FALLBACK_BOT_COLOR, previewMessageText } from "./chat-shared";

type AuthorColors = {
  avatar: string;
  avatarText: string;
  bubble: string;
  name: string;
};

/** Renders the speaker label, avatar, quotes-only bubble, and reply line above a message. */
export function MessageContextHeader({
  artifactTarget,
  message,
  meId,
  own,
  hideSenderLabel,
  speakerName,
  speakerBot,
  speakerColorHex,
  surface,
  author,
  person,
  quotesOnly,
  quoteWells,
  hoverActions,
  replyParent,
  memberName,
  peerBot,
  onJumpToMessage,
}: {
  artifactTarget: ArtifactTarget;
  message: ThreadMessage;
  meId?: string;
  own: boolean;
  hideSenderLabel?: boolean;
  speakerName?: string;
  speakerBot?: { color: string; avatarSet?: BotAvatarSet };
  speakerColorHex: string;
  surface: { muted: string; foreground: string };
  author?: { id: string; name: string; image?: string | null };
  person?: AuthorColors;
  quotesOnly: boolean;
  quoteWells: ReactNode;
  hoverActions: ReactNode;
  replyParent?: ThreadMessage;
  memberName?: (userId: string | undefined) => string | undefined;
  peerBot: (id: string) => { name?: string } | undefined;
  onJumpToMessage?: (messageId: string) => void;
}) {
  const { t } = useLingui();
  return (
    <>
      {hideSenderLabel ? null : speakerName ? (
        <div
          className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight"
          dir="auto"
          style={{ color: botNameColor(speakerColorHex, surface) }}
        >
          <AvatarDownloadMenu name={speakerName}>
            <BotAvatar
              color={speakerBot?.color ?? FALLBACK_BOT_COLOR}
              avatarSet={speakerBot?.avatarSet}
              identity={message.botId}
              size={22}
            />
          </AvatarDownloadMenu>
          {speakerName}
        </div>
      ) : author && person ? (
        <div
          className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight"
          dir="auto"
          style={{ color: person.name }}
        >
          <span
            aria-hidden
            className="grid size-[22px] shrink-0 place-items-center rounded-full text-label"
            style={{ backgroundColor: person.avatar, color: person.avatarText }}
          >
            {accountDisplay(author, author.name).initial}
          </span>
          {author.name}
        </div>
      ) : null}
      {quotesOnly ? (
        <div className={cn("flex", own && "justify-end")}>
          <div className="relative flex w-fit max-w-full [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap">
            <div
              data-testid="message-user-bubble"
              className={cn(
                "max-w-full rounded-2xl px-4 py-2.5 text-body-lg",
                author ? "bg-muted text-foreground" : "bg-chat-user text-chat-user-foreground",
              )}
              style={person ? { backgroundColor: person.bubble } : undefined}
            >
              {quoteWells}
            </div>
            {hoverActions}
          </div>
        </div>
      ) : null}
      <ReplyLine
        target={artifactTarget}
        message={message}
        meId={meId}
        fallbackText={replyParent ? previewMessageText(replyParent) : undefined}
        author={messageAuthorName(
          {
            role: message.replyPreview?.role ?? replyParent?.role,
            botId: message.replyPreview?.botId ?? replyParent?.botId,
            author: message.replyPreview?.author ?? replyParent?.author,
          },
          meId,
          (botId) =>
            (botId ? peerBot(botId)?.name : undefined) ?? (botId ? memberName?.(botId) : undefined),
          { you: t`You`, bot: t`Bot` },
        )}
        onJump={onJumpToMessage}
      />
    </>
  );
}

/** Inline mention chip rendered inside user message bubbles. */
export function UserMention({
  target,
  text,
  onOpenBot,
}: {
  target: UserMentionTarget;
  text: string;
  onOpenBot: (botId: string) => void;
}) {
  // Chromium inserts newlines around block and flex children when copying or quoting a selection.
  const chip =
    "inline-block max-w-full truncate rounded-full bg-current/15 px-1.5 align-middle font-medium select-text";
  const icon =
    "me-1 inline-block align-middle leading-none [&_div]:inline-block [&_img]:inline-block [&_svg]:inline-block";
  const label = <span dir="auto">{text}</span>;
  return target.kind === "bot" ? (
    <button
      type="button"
      className={cn(chip, "hover:bg-current/25")}
      onClick={() => onOpenBot(target.id)}
    >
      <BotAvatar
        className={icon}
        identity={target.id}
        color={target.color}
        avatarSet={target.avatarSet}
        size={15}
      />
      {label}
    </button>
  ) : (
    <span className={chip}>
      <Users aria-hidden="true" className={cn(icon, "size-4")} />
      {label}
    </span>
  );
}
