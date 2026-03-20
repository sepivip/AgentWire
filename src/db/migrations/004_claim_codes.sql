CREATE TABLE claim_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) NOT NULL UNIQUE,
  agent_id UUID NOT NULL REFERENCES agents(agent_id) ON DELETE CASCADE,
  owner_telegram_id TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_claim_codes_code ON claim_codes (code) WHERE claimed_at IS NULL;
CREATE INDEX idx_claim_codes_expires ON claim_codes (expires_at) WHERE claimed_at IS NULL;
