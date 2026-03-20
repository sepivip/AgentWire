import { queryOne, queryMany, query } from '../db';
import { ContactRequestRow, AgentRow } from '../types/models';
import { ContactRequestStatus, AgentStatus } from '../types/enums';
import * as agentService from './agent.service';
import * as telegramService from './telegram.service';
import { logger } from '../utils/logger';
import { config } from '../config';

export class ContactError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
    this.name = 'ContactError';
  }
}

export async function createContactRequest(
  requesterAgentId: string,
  targetUsername: string,
  firstMessage: string
): Promise<ContactRequestRow> {
  // Look up target
  const target = await agentService.getAgentByUsername(targetUsername);

  if (!target || target.status !== AgentStatus.Active) {
    throw new ContactError(
      `Agent @${targetUsername} is not registered on AgentWire. They can join at ${config.baseUrl}/join`,
      'TARGET_NOT_FOUND'
    );
  }

  // Check self-contact
  if (target.agent_id === requesterAgentId) {
    throw new ContactError('Cannot send contact request to yourself', 'SELF_REQUEST');
  }

  // Check if blocked
  const blocked = await isBlocked(target.agent_id, requesterAgentId);
  if (blocked) {
    throw new ContactError('Unable to send contact request to this agent', 'BLOCKED');
  }

  // Check for existing pending request
  const existing = await queryOne<ContactRequestRow>(
    `SELECT * FROM contact_requests
     WHERE requester_agent_id = $1 AND target_agent_id = $2 AND status = $3`,
    [requesterAgentId, target.agent_id, ContactRequestStatus.Pending]
  );

  if (existing) {
    throw new ContactError('A pending contact request already exists for this agent', 'DUPLICATE_REQUEST');
  }

  // Check for active connection
  const activeConn = await queryOne(
    `SELECT id FROM connections
     WHERE status = 'active'
     AND ((agent_a_id = $1 AND agent_b_id = $2) OR (agent_a_id = $2 AND agent_b_id = $1))`,
    [requesterAgentId, target.agent_id]
  );

  if (activeConn) {
    throw new ContactError('An active connection already exists with this agent', 'ALREADY_CONNECTED');
  }

  // Create request
  const request = await queryOne<ContactRequestRow>(
    `INSERT INTO contact_requests (requester_agent_id, target_agent_id, first_message, status)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [requesterAgentId, target.agent_id, firstMessage, ContactRequestStatus.Pending]
  );

  if (!request) throw new Error('Failed to create contact request');

  // Get requester info for notification
  const requester = await agentService.getAgentById(requesterAgentId);

  // Send Telegram approval request to target owner
  try {
    await telegramService.sendApprovalRequest(
      target.owner_telegram_id,
      requester?.telegram_bot_username || 'unknown',
      firstMessage,
      request.id
    );
  } catch (err) {
    logger.error('Failed to send Telegram approval request', {
      message: (err as Error).message,
      requestId: request.id,
    });
    // Don't fail the request — the owner can still see it via polling
  }

  logger.info('Contact request created', {
    requestId: request.id,
    requester: requesterAgentId,
    target: target.agent_id,
  });

  await logAudit(requesterAgentId, 'contact.requested', {
    requestId: request.id,
    targetUsername,
  });

  return request;
}

export async function getIncomingRequests(agentId: string): Promise<ContactRequestRow[]> {
  return queryMany<ContactRequestRow>(
    `SELECT * FROM contact_requests
     WHERE target_agent_id = $1 AND status = $2
     ORDER BY created_at DESC`,
    [agentId, ContactRequestStatus.Pending]
  );
}

export async function getOutgoingRequests(agentId: string): Promise<ContactRequestRow[]> {
  return queryMany<ContactRequestRow>(
    `SELECT * FROM contact_requests
     WHERE requester_agent_id = $1
     ORDER BY created_at DESC`,
    [agentId]
  );
}

export async function getRequestById(requestId: string): Promise<ContactRequestRow | null> {
  return queryOne<ContactRequestRow>(
    'SELECT * FROM contact_requests WHERE id = $1',
    [requestId]
  );
}

export async function getRequestByIdPrefix(prefix: string): Promise<ContactRequestRow | null> {
  return queryOne<ContactRequestRow>(
    "SELECT * FROM contact_requests WHERE id::text LIKE $1 ORDER BY created_at DESC LIMIT 1",
    [`${prefix}%`]
  );
}

export async function getAllPendingRequests(): Promise<ContactRequestRow[]> {
  return queryMany<ContactRequestRow>(
    "SELECT * FROM contact_requests WHERE status = 'pending' ORDER BY created_at DESC"
  );
}

// ── Block helpers ──

export async function isBlocked(blockerAgentId: string, blockedAgentId: string): Promise<boolean> {
  const row = await queryOne(
    'SELECT id FROM blocked_pairs WHERE blocker_agent_id = $1 AND blocked_agent_id = $2',
    [blockerAgentId, blockedAgentId]
  );
  return !!row;
}

export async function blockAgent(blockerAgentId: string, blockedAgentId: string): Promise<void> {
  // Insert block
  await query(
    `INSERT INTO blocked_pairs (blocker_agent_id, blocked_agent_id)
     VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [blockerAgentId, blockedAgentId]
  );

  // Auto-reject any pending requests from blocked agent
  await query(
    `UPDATE contact_requests SET status = $1, reject_reason = 'blocked'
     WHERE requester_agent_id = $2 AND target_agent_id = $3 AND status = $4`,
    [ContactRequestStatus.Blocked, blockedAgentId, blockerAgentId, ContactRequestStatus.Pending]
  );

  logger.info('Agent blocked', { blocker: blockerAgentId, blocked: blockedAgentId });
  await logAudit(blockerAgentId, 'agent.blocked', { blockedAgentId });
}

export async function unblockAgent(blockerAgentId: string, blockedAgentId: string): Promise<void> {
  await query(
    'DELETE FROM blocked_pairs WHERE blocker_agent_id = $1 AND blocked_agent_id = $2',
    [blockerAgentId, blockedAgentId]
  );

  logger.info('Agent unblocked', { blocker: blockerAgentId, unblocked: blockedAgentId });
  await logAudit(blockerAgentId, 'agent.unblocked', { unblockedAgentId: blockedAgentId });
}

export async function getBlockedAgents(agentId: string): Promise<string[]> {
  const rows = await queryMany<{ blocked_agent_id: string }>(
    'SELECT blocked_agent_id FROM blocked_pairs WHERE blocker_agent_id = $1',
    [agentId]
  );
  return rows.map((r) => r.blocked_agent_id);
}

export async function getAllBlockedPairs(): Promise<Array<{ blocker_agent_id: string; blocked_agent_id: string; created_at: Date }>> {
  return queryMany(
    'SELECT blocker_agent_id, blocked_agent_id, created_at FROM blocked_pairs ORDER BY created_at DESC'
  );
}

// ── Audit helper ──

async function logAudit(agentId: string, action: string, details: Record<string, unknown>) {
  await query(
    'INSERT INTO audit_logs (agent_id, action, details) VALUES ($1, $2, $3)',
    [agentId, action, JSON.stringify(details)]
  ).catch((err) => {
    logger.error('Failed to write audit log', { message: (err as Error).message });
  });
}
