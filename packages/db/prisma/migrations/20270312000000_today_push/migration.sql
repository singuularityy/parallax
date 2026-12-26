CREATE TABLE today_push_claims (
  "userId" TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId", key)
);
CREATE INDEX "today_push_claims_createdAt_idx" ON today_push_claims ("createdAt");
ALTER TABLE today_push_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY today_push_system ON today_push_claims USING ((SELECT app_rls_bypass()));
CREATE POLICY today_push_owner ON today_push_claims USING ("userId" = NULLIF(current_setting('app.user_id', true),''));
CREATE INDEX "agent_briefing_pending_idx" ON agent_briefing_items ("createdAt") WHERE approval='pending' AND NOT archived;
