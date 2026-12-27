CREATE TABLE "interactive_cards" (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL REFERENCES "spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "threadId" TEXT NOT NULL REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "cardType" TEXT NOT NULL,
  card JSONB NOT NULL,
  "cardVersion" INTEGER NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "auditRef" TEXT NOT NULL,
  "serverIssued" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "interactive_cards_spaceId_messageId_idx" ON "interactive_cards"("spaceId", "messageId");
CREATE INDEX "interactive_cards_threadId_idx" ON "interactive_cards"("threadId");
ALTER TABLE "interactive_cards" ENABLE ROW LEVEL SECURITY;
CREATE POLICY interactive_cards_tenant ON "interactive_cards" USING
  ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY interactive_cards_system ON "interactive_cards" USING ((SELECT app_rls_bypass()));

CREATE TABLE "interactive_card_submissions" (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "cardId" TEXT NOT NULL REFERENCES "interactive_cards"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "cardVersion" INTEGER NOT NULL,
  "auditRef" TEXT NOT NULL,
  action TEXT NOT NULL,
  "intentValue" JSONB,
  route TEXT NOT NULL,
  "resultCard" JSONB NOT NULL,
  "resultVersion" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "interactive_card_submissions_scope_key"
  ON "interactive_card_submissions"("spaceId", "actorUserId", "cardId", "idempotencyKey");
CREATE INDEX "interactive_card_submissions_cardId_createdAt_idx"
  ON "interactive_card_submissions"("cardId", "createdAt");
ALTER TABLE "interactive_card_submissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY interactive_card_submissions_tenant ON "interactive_card_submissions" USING
  ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY interactive_card_submissions_system ON "interactive_card_submissions" USING ((SELECT app_rls_bypass()));

CREATE TABLE "interactive_card_events" (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "cardId" TEXT NOT NULL REFERENCES "interactive_cards"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "messageId" TEXT NOT NULL,
  type TEXT NOT NULL,
  "actorUserId" TEXT,
  "cardVersion" INTEGER NOT NULL,
  "eventDetail" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "interactive_card_events_cardId_createdAt_idx"
  ON "interactive_card_events"("cardId", "createdAt");
ALTER TABLE "interactive_card_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY interactive_card_events_tenant ON "interactive_card_events" USING
  ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY interactive_card_events_system ON "interactive_card_events" USING ((SELECT app_rls_bypass()));

CREATE TABLE "interactive_card_sa_sessions" (
  id TEXT PRIMARY KEY,
  "spaceId" TEXT NOT NULL,
  "cardId" TEXT NOT NULL REFERENCES "interactive_cards"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "holderUserId" TEXT,
  "holderLabel" TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "releasedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "interactive_card_sa_sessions_spaceId_cardId_idx"
  ON "interactive_card_sa_sessions"("spaceId", "cardId");
ALTER TABLE "interactive_card_sa_sessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY interactive_card_sa_sessions_tenant ON "interactive_card_sa_sessions" USING
  ("spaceId" = NULLIF(current_setting('app.space_id', true), ''));
CREATE POLICY interactive_card_sa_sessions_system ON "interactive_card_sa_sessions" USING ((SELECT app_rls_bypass()));
