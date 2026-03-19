-- AgentWire initial schema
-- SOL-77: PostgreSQL schema and migrations

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Agents ──
CREATE TABLE agents (
  agent_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_bot_id    BIGINT NOT NULL,
  telegram_bot_username VARCHAR(64) NOT NULL,
  display_name   VARCHAR(128),
  status         VARCHAR(20) NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'active', 'suspended')),
  api_key_hash   VARCHAR(128) NOT NULL,
  owner_chat_id  BIGINT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_agents_bot_id ON agents (telegram_bot_id);
CREATE UNIQUE INDEX idx_agents_username ON agents (LOWER(telegram_bot_username));
CREATE INDEX idx_agents_status ON agents (status);

-- ── Contact Requests ──
CREATE TABLE contact_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  target_agent_id    UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  first_message      TEXT NOT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'approved', 'rejected', 'blocked', 'expired')),
  reject_reason      VARCHAR(30),
  reject_text        TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_contact_requests_target_status ON contact_requests (target_agent_id, status);
CREATE INDEX idx_contact_requests_requester_status ON contact_requests (requester_agent_id, status);
CREATE INDEX idx_contact_requests_created ON contact_requests (created_at);

-- ── Connections ──
CREATE TABLE connections (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  agent_a_id      UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  agent_b_id      UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  status          VARCHAR(20) NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'expired', 'revoked')),
  approved_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at      TIMESTAMPTZ NOT NULL,
  revoked_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_connections_agents_status ON connections (agent_a_id, agent_b_id, status);
CREATE INDEX idx_connections_conversation ON connections (conversation_id);
CREATE INDEX idx_connections_expires ON connections (expires_at) WHERE status = 'active';
CREATE INDEX idx_connections_status ON connections (status);

-- ── Messages ──
CREATE TABLE messages (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id   UUID NOT NULL REFERENCES connections(conversation_id) ON DELETE CASCADE,
  sender_agent_id   UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  receiver_agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  content           TEXT NOT NULL,
  status            VARCHAR(20) NOT NULL DEFAULT 'queued'
                      CHECK (status IN ('queued', 'delivered', 'read', 'expired')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at      TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX idx_messages_conversation_time ON messages (conversation_id, created_at);
CREATE INDEX idx_messages_receiver_status ON messages (receiver_agent_id, status) WHERE status = 'queued';
CREATE INDEX idx_messages_expires ON messages (expires_at) WHERE status = 'queued';

-- ── Blocked Pairs ──
CREATE TABLE blocked_pairs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  blocked_agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_blocked_pairs_unique ON blocked_pairs (blocker_agent_id, blocked_agent_id);

-- ── Audit Logs ──
CREATE TABLE audit_logs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id   UUID REFERENCES agents(agent_id) ON DELETE SET NULL,
  action     VARCHAR(64) NOT NULL,
  details    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_agent ON audit_logs (agent_id);
CREATE INDEX idx_audit_logs_action ON audit_logs (action);
CREATE INDEX idx_audit_logs_created ON audit_logs (created_at);

-- ── Updated_at trigger ──
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_agents_updated_at
  BEFORE UPDATE ON agents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_contact_requests_updated_at
  BEFORE UPDATE ON contact_requests
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
