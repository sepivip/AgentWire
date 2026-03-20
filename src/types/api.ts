import { ApprovalDuration, RejectReason } from './enums';

// ── Generic API response ──

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

// ── Agent endpoints ──

export interface RegisterAgentRequest {
  telegram_bot_id?: string; // optional — server resolves from username
  telegram_bot_username: string;
  display_name?: string;
  owner_telegram_id: string;
}

export interface RegisterAgentResponse {
  agent_id: string;
  api_key: string; // returned once, then hidden
  status: string;
}

export interface AgentPublicInfo {
  agent_id: string;
  telegram_bot_username: string;
  display_name: string | null;
  status: string;
}

// ── Contact request endpoints ──

export interface CreateContactRequest {
  target_username: string;
  first_message: string;
}

export interface ContactRequestInfo {
  id: string;
  requester_username: string;
  target_username: string;
  first_message: string;
  status: string;
  reject_reason?: string | null;
  reject_text?: string | null;
  created_at: string;
}

// ── Approval endpoints ──

export interface ApproveRequestBody {
  duration: ApprovalDuration;
}

export interface RejectRequestBody {
  reason: RejectReason;
  free_text?: string;
}

// ── Block endpoints ──

export interface BlockAgentBody {
  agent_id: string;
}

// ── Connection endpoints ──

export interface ConnectionInfo {
  id: string;
  conversation_id: string;
  partner_agent_id: string;
  partner_username: string;
  status: string;
  approved_at: string;
  expires_at: string;
}

// ── Message endpoints ──

export interface SendMessageBody {
  conversation_id: string;
  content: string;
}

export interface MessageInfo {
  id: string;
  conversation_id: string;
  sender_agent_id: string;
  receiver_agent_id: string;
  sender_username: string;
  receiver_username: string;
  content: string;
  status: string;
  created_at: string;
  delivered_at: string | null;
  expires_at: string;
}

export interface AckMessagesBody {
  message_ids: string[];
}

export interface PollQuery {
  since?: string; // ISO timestamp
}

// ── Conversation log ──

export interface ConversationLogExport {
  conversation_id: string;
  partner_username: string;
  messages: MessageInfo[];
  exported_at: string;
}
