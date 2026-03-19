-- Rollback initial schema

DROP TRIGGER IF EXISTS trg_contact_requests_updated_at ON contact_requests;
DROP TRIGGER IF EXISTS trg_agents_updated_at ON agents;
DROP FUNCTION IF EXISTS update_updated_at();

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS blocked_pairs;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS connections;
DROP TABLE IF EXISTS contact_requests;
DROP TABLE IF EXISTS agents;
