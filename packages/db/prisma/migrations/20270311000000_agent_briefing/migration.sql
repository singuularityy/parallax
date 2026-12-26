CREATE TABLE agent_briefing_items (
 id TEXT PRIMARY KEY,
 "spaceId" TEXT NOT NULL,
 "userId" TEXT NOT NULL,
 "botId" TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "messageId" TEXT REFERENCES messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "sourceKey" TEXT NOT NULL,
 payload JSONB NOT NULL,
 approval TEXT CHECK (approval IN ('pending','approved','rejected','executed')),
 bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
 archived BOOLEAN NOT NULL DEFAULT FALSE,
 "calendarAdded" BOOLEAN NOT NULL DEFAULT FALSE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("spaceId","userId") REFERENCES space_members("spaceId","userId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "agent_briefing_items_spaceId_userId_botId_sourceKey_key" ON agent_briefing_items("spaceId","userId","botId","sourceKey");
CREATE INDEX "agent_briefing_items_spaceId_userId_createdAt_idx" ON agent_briefing_items("spaceId","userId","createdAt");
CREATE INDEX "agent_briefing_items_messageId_idx" ON agent_briefing_items("messageId");
ALTER TABLE agent_briefing_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY briefing_tenant ON agent_briefing_items USING
 ("spaceId" = NULLIF(current_setting('app.space_id',true),'') AND "userId" = NULLIF(current_setting('app.user_id',true),''));
CREATE POLICY briefing_system ON agent_briefing_items USING ((SELECT app_rls_bypass()));
