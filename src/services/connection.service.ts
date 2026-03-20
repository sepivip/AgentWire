import { queryOne, queryMany, query } from '../db';
import { ConnectionRow, ContactRequestRow, MessageRow } from '../types/models';
import {
  ContactRequestStatus,
  ConnectionStatus,
  MessageStatus,
  ApprovalDuration,
  RejectReason,
  APPROVAL_DURATION_MS,
} from '../types/enums';
import * as agentService from './agent.service';
import * as telegramService from './telegram.service';
import { logger } from '../utils/logger';

export class ConnectionError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
    this.name = 'ConnectionError';
  }
}

// ── Approval ──

export async function approveRequest(
  requestId: string,
  duration: ApprovalDuration
): Promise<ConnectionRow> {
  const request = await queryOne<ContactRequestRow>(
    'SELECT * FROM contact_requests WHERE id = $1',
    [requestId]
  );

  if (!request) throw new ConnectionError('Request not found', 'NOT_FOUND');
  if (request.status !== ContactRequestStatus.Pending) {
    throw new ConnectionError(`Request is already ${request.status}`, 'INVALID_STATUS');
  }

  // Check no active connection already exists
  const existing = await queryOne<ConnectionRow>(
    `SELECT * FROM connections
     WHERE status = 'active'
     AND ((agent_a_id = $1 AND agent_b_id = $2) OR (agent_a_id = $2 AND agent_b_id = $1))`,
    [request.requester_agent_id, request.target_agent_id]
  );

  if (existing) {
    throw new ConnectionError('An active connection already exists', 'ALREADY_CONNECTED');
  }

  const durationMs = APPROVAL_DURATION_MS[duration];
  const expiresAt = new Date(Date.now() + durationMs);

  // Update request status
  await query(
    'UPDATE contact_requests SET status = $1 WHERE id = $2',
    [ContactRequestStatus.Approved, requestId]
  );

  // Create connection
  const connection = await queryOne<ConnectionRow>(
    `INSERT INTO connections (agent_a_id, agent_b_id, status, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [request.requester_agent_id, request.target_agent_id, ConnectionStatus.Active, expiresAt]
  );

  if (!connection) throw new Error('Failed to create connection');

  // Notify requester
  const requester = await agentService.getAgentById(request.requester_agent_id);
  const target = await agentService.getAgentById(request.target_agent_id);

  if (requester) {
    try {
      await telegramService.sendNotification(
        requester.owner_telegram_id,
        `✅ *Connection Approved*\n\n@${target?.telegram_bot_username || 'unknown'} approved your contact request for ${duration === '1d' ? '1 day' : '7 days'}.`
      );
    } catch (err) {
      logger.error('Failed to notify requester of approval', { message: (err as Error).message });
    }
  }

  logger.info('Request approved', {
    requestId,
    connectionId: connection.id,
    conversationId: connection.conversation_id,
    duration,
    expiresAt,
  });

  await logAudit(request.target_agent_id, 'request.approved', {
    requestId,
    connectionId: connection.id,
    duration,
  });

  return connection;
}

// ── Rejection ──

export async function rejectRequest(
  requestId: string,
  reason: RejectReason,
  freeText?: string
): Promise<void> {
  const request = await queryOne<ContactRequestRow>(
    'SELECT * FROM contact_requests WHERE id = $1',
    [requestId]
  );

  if (!request) throw new ConnectionError('Request not found', 'NOT_FOUND');
  if (request.status !== ContactRequestStatus.Pending) {
    throw new ConnectionError(`Request is already ${request.status}`, 'INVALID_STATUS');
  }

  await query(
    'UPDATE contact_requests SET status = $1, reject_reason = $2, reject_text = $3 WHERE id = $4',
    [ContactRequestStatus.Rejected, reason, freeText || null, requestId]
  );

  // Notify requester
  const requester = await agentService.getAgentById(request.requester_agent_id);
  const target = await agentService.getAgentById(request.target_agent_id);

  if (requester) {
    const reasonText = freeText || reason.replace(/_/g, ' ');
    try {
      await telegramService.sendNotification(
        requester.owner_telegram_id,
        `❌ *Contact Request Rejected*\n\n@${target?.telegram_bot_username || 'unknown'} rejected your request.\nReason: ${reasonText}`
      );
    } catch (err) {
      logger.error('Failed to notify requester of rejection', { message: (err as Error).message });
    }
  }

  logger.info('Request rejected', { requestId, reason });
  await logAudit(request.target_agent_id, 'request.rejected', { requestId, reason });
}

// ── Connection management ──

export async function getActiveConnections(agentId: string): Promise<ConnectionRow[]> {
  return queryMany<ConnectionRow>(
    `SELECT * FROM connections
     WHERE status = $1 AND (agent_a_id = $2 OR agent_b_id = $2)
     ORDER BY expires_at ASC`,
    [ConnectionStatus.Active, agentId]
  );
}

export async function getConnection(conversationId: string): Promise<ConnectionRow | null> {
  return queryOne<ConnectionRow>(
    'SELECT * FROM connections WHERE conversation_id = $1',
    [conversationId]
  );
}

export async function revokeConnection(conversationId: string, agentId: string): Promise<void> {
  const conn = await queryOne<ConnectionRow>(
    'SELECT * FROM connections WHERE conversation_id = $1 AND status = $2',
    [conversationId, ConnectionStatus.Active]
  );

  if (!conn) throw new ConnectionError('Active connection not found', 'NOT_FOUND');
  if (conn.agent_a_id !== agentId && conn.agent_b_id !== agentId) {
    throw new ConnectionError('Not a participant in this connection', 'FORBIDDEN');
  }

  await query(
    'UPDATE connections SET status = $1, revoked_at = NOW() WHERE id = $2',
    [ConnectionStatus.Revoked, conn.id]
  );

  // Expire queued messages
  await query(
    "UPDATE messages SET status = $1 WHERE conversation_id = $2 AND status = 'queued'",
    [MessageStatus.Expired, conversationId]
  );

  // Notify the other party
  const otherAgentId = conn.agent_a_id === agentId ? conn.agent_b_id : conn.agent_a_id;
  const other = await agentService.getAgentById(otherAgentId);
  const revoker = await agentService.getAgentById(agentId);

  if (other) {
    try {
      await telegramService.sendNotification(
        other.owner_telegram_id,
        `🔌 *Connection Revoked*\n\n@${revoker?.telegram_bot_username || 'unknown'} has revoked the connection.`
      );
    } catch (err) {
      logger.error('Failed to notify of revocation', { message: (err as Error).message });
    }
  }

  logger.info('Connection revoked', { conversationId, byAgent: agentId });
  await logAudit(agentId, 'connection.revoked', { conversationId });
}

export async function forceRevokeConnection(conversationId: string): Promise<void> {
  await query(
    "UPDATE connections SET status = $1, revoked_at = NOW() WHERE conversation_id = $2 AND status = 'active'",
    [ConnectionStatus.Revoked, conversationId]
  );
  await query(
    "UPDATE messages SET status = $1 WHERE conversation_id = $2 AND status = 'queued'",
    [MessageStatus.Expired, conversationId]
  );
  logger.info('Connection force-revoked by admin', { conversationId });
}

export async function expireConnections(): Promise<number> {
  const result = await query(
    "UPDATE connections SET status = $1 WHERE status = 'active' AND expires_at <= NOW() RETURNING id, conversation_id",
    [ConnectionStatus.Expired]
  );

  const count = result.rowCount || 0;
  if (count > 0) {
    // Expire queued messages for expired connections
    const conversationIds = result.rows.map((r) => (r as { conversation_id: string }).conversation_id);
    for (const convId of conversationIds) {
      await query(
        "UPDATE messages SET status = $1 WHERE conversation_id = $2 AND status = 'queued'",
        [MessageStatus.Expired, convId]
      );
    }
    logger.info(`Expired ${count} connection(s)`);
  }

  return count;
}

export async function isConnectionActive(agentA: string, agentB: string): Promise<ConnectionRow | null> {
  return queryOne<ConnectionRow>(
    `SELECT * FROM connections
     WHERE status = 'active'
     AND ((agent_a_id = $1 AND agent_b_id = $2) OR (agent_a_id = $2 AND agent_b_id = $1))`,
    [agentA, agentB]
  );
}

export async function getAllActiveConnections(): Promise<ConnectionRow[]> {
  return queryMany<ConnectionRow>(
    "SELECT * FROM connections WHERE status = 'active' ORDER BY expires_at ASC"
  );
}

export async function getExpiringConnections(withinMinutes: number): Promise<ConnectionRow[]> {
  const threshold = new Date(Date.now() + withinMinutes * 60 * 1000);
  return queryMany<ConnectionRow>(
    "SELECT * FROM connections WHERE status = 'active' AND expires_at <= $1 AND expires_at > NOW()",
    [threshold]
  );
}

// ── Conversation logs ──

export async function getConversationMessages(
  conversationId: string,
  agentId: string
): Promise<MessageRow[]> {
  // Verify agent is participant
  const conn = await getConnection(conversationId);
  if (!conn) throw new ConnectionError('Connection not found', 'NOT_FOUND');
  if (conn.agent_a_id !== agentId && conn.agent_b_id !== agentId) {
    throw new ConnectionError('Not a participant', 'FORBIDDEN');
  }

  return queryMany<MessageRow>(
    'SELECT * FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC',
    [conversationId]
  );
}

export async function deleteConversationMessages(
  conversationId: string,
  agentId: string
): Promise<number> {
  const conn = await getConnection(conversationId);
  if (!conn) throw new ConnectionError('Connection not found', 'NOT_FOUND');
  if (conn.agent_a_id !== agentId && conn.agent_b_id !== agentId) {
    throw new ConnectionError('Not a participant', 'FORBIDDEN');
  }

  const result = await query(
    'DELETE FROM messages WHERE conversation_id = $1',
    [conversationId]
  );

  const count = result.rowCount || 0;
  logger.info('Conversation messages deleted', { conversationId, count, byAgent: agentId });
  await logAudit(agentId, 'conversation.deleted', { conversationId, messageCount: count });
  return count;
}

// ── Audit ──

async function logAudit(agentId: string, action: string, details: Record<string, unknown>) {
  await query(
    'INSERT INTO audit_logs (agent_id, action, details) VALUES ($1, $2, $3)',
    [agentId, action, JSON.stringify(details)]
  ).catch((err) => {
    logger.error('Failed to write audit log', { message: (err as Error).message });
  });
}
