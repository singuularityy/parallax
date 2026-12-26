# Agent action protocol

Apply the Prisma migration and regenerate the client before deploying producers. The contract lives in `packages/contracts/src/agent-actions.ts`. No agent registration or renderer change is required for a new producer.

## Publish

Return a closed Markdown fence in a completed reply in the owner's direct chat. Use one instance of each offered action, at most 20 cards per message. Give each proposal a distinct title or detail.

```agent-action
{
  "title": "Review the application",
  "summary": "The application closes on Friday.",
  "detail": "Design programme",
  "actions": [
    {"actionType":"approval","draft":"Please confirm receipt."},
    {"actionType":"calendar_event","startsAt":"2030-04-05T09:00:00+03:00"},
    {"actionType":"bookmark"},
    {"actionType":"archive"}
  ]
}
```

Alternatively call the authenticated `briefing/publish` RPC with `{botId, key, payload}` where payload is the object above. Use a stable key per output. Reusing it returns the original item for that owner, space and bot. Choose one publishing method per item. Never give a model a user session.

Existing `hermes` and `atlas` fences are normalized at ingestion. Mark courier messages with `courier: true` to apply the delivery draft. Supply a zoned `startsAt` or an Atlas ISO deadline to offer scheduling. A date alone means midnight UTC.

## Read and act

- `briefing/list` accepts `{}` for active items, `{saved:true}` for favorites including archived items, or `{messageId}` for chat. Use the last item ID as `before` for the next 50. Refresh on briefing changes and completed runs.
- `briefing/act` accepts `{id,actionType}` and requires `decision` of `approve` or `reject` for approval. Clients cannot replace stored action parameters. Only a pending request can change decision.
- A draft alone records approval. To send mail include both `to` and the agent's own `mailboxId` inside the approval action. Existing mail permissions and recipient restrictions apply. Execution is recorded only after provider success. An approved email without confirmed execution needs manual reconciliation before a new request. No automatic resend.
- Calendar writes create one private 30-minute internal event. Backup is best effort when a single connected personal calendar provider exposes a writable, owned primary Google calendar. An unavailable backup never rolls back the internal event.
- Set Nexus to private conversation mode and schedule a morning routine between 05:00 and noon in the account zone. The routine receives up to 20 recent items from other agents, including older pending decisions. Group chats and routines with computer access are excluded. No draft or recipient fields are passed.

Both Today screens and chat use the same action definitions. Unknown actions, duplicate action types and incomplete email targets are rejected.
