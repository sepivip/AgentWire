import {
  AgentStatus,
  ContactRequestStatus,
  ConnectionStatus,
  MessageStatus,
} from './enums';

// ── Database row types ──

export interface AgentRow {
  agent_id: string;
  telegram_bot_id: string; // bigint comes as string from pg
  telegram_bot_username: string;
  display_name: string | null;
  status: AgentStatus;
  api_key_hash: string;
  owner_telegram_id: string; // bigint comes as string from pg
  created_at: Date;
  updated_at: Date;
}

export interface ContactRequestRow {
  id: string;
  requester_agent_id: string;
  target_agent_id: string;
  first_message: string;
  status: ContactRequestStatus;
  reject_reason: string | null;
  reject_text: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ConnectionRow {
  id: string;
  conversation_id: string;
  agent_a_id: string;
  agent_b_id: string;
  status: ConnectionStatus;
  approved_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_agent_id: string;
  receiver_agent_id: string;
  content: string;
  status: MessageStatus;
  created_at: Date;
  delivered_at: Date | null;
  expires_at: Date;
}

export interface BlockedPairRow {
  id: string;
  blocker_agent_id: string;
  blocked_agent_id: string;
  created_at: Date;
}

export interface AuditLogRow {
  id: string;
  agent_id: string | null;
  action: string;
  details: Record<string, unknown> | null;
  created_at: Date;
}
