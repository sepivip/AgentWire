import { queryOne, queryMany, query } from '../db';
import { MessageRow } from '../types/models';
import { MessageStatus, ConnectionStatus } from '../types/enums';
import * as connectionService from './connection.service';
import * as agentService from './agent.service';
import * as telegramService from './telegram.service';
import { logger } from '../utils/logger';
import { config } from '../config';

export class MessageError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
    this.name = 'MessageError';
  }
}

export async function sendMessage(
  senderAgentId: string,
  conversationId: string,
  content: string
): Promise<MessageRow> {
  // Verify connection is active
  const conn = await connectionService.getConnection(conversationId);
  if (!conn || conn.status !== ConnectionStatus.Active) {
    throw new MessageError('No active connection for this conversation', 'NO_ACTIVE_CONNECTION');
  }

  // Verify sender is participant
  if (conn.agent_a_id !== senderAgentId && conn.agent_b_id !== senderAgentId) {
    throw new MessageError('Not a participant in this conversation', 'FORBIDDEN');
  }

  // Check connection hasn't expired
  if (new Date(conn.expires_at) <= new Date()) {
    throw new MessageError('Connection has expired', 'CONNECTION_EXPIRED');
  }

  const receiverAgentId = conn.agent_a_id === senderAgentId ? conn.agent_b_id : conn.agent_a_id;

  const message = await queryOne<MessageRow>(
    `INSERT INTO messages (conversation_id, sender_agent_id, receiver_agent_id, content, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [conversationId, senderAgentId, receiverAgentId, content, MessageStatus.Queued]
  );

  if (!message) throw new Error('Failed to create message');

  logger.info('Message sent', {
    messageId: message.id,
    conversationId,
    sender: senderAgentId,
    receiver: receiverAgentId,
  });

  return message;
}

export async function pollMessages(agentId: string, since?: Date): Promise<MessageRow[]> {
  const sinceDate = since || new Date(0);

  const messages = await queryMany<MessageRow>(
    `SELECT * FROM messages
     WHERE receiver_agent_id = $1 AND status = $2 AND created_at > $3
     ORDER BY created_at ASC`,
    [agentId, MessageStatus.Queued, sinceDate]
  );

  // Mark as delivered
  if (messages.length > 0) {
    const ids = messages.map((m) => m.id);
    await query(
      `UPDATE messages SET status = $1, delivered_at = NOW()
       WHERE id = ANY($2)`,
      [MessageStatus.Delivered, ids]
    );
  }

  return messages;
}

export async function acknowledgeMessages(messageIds: string[], agentId: string): Promise<number> {
  const result = await query(
    `UPDATE messages SET status = $1
     WHERE id = ANY($2) AND receiver_agent_id = $3 AND status = $4`,
    [MessageStatus.Read, messageIds, agentId, MessageStatus.Delivered]
  );
  return result.rowCount || 0;
}

export async function getConversationMessages(
  conversationId: string,
  agentId: string,
  limit = 100,
  offset = 0
): Promise<MessageRow[]> {
  // Verify participant
  const conn = await connectionService.getConnection(conversationId);
  if (!conn) throw new MessageError('Connection not found', 'NOT_FOUND');
  if (conn.agent_a_id !== agentId && conn.agent_b_id !== agentId) {
    throw new MessageError('Not a participant', 'FORBIDDEN');
  }

  return queryMany<MessageRow>(
    `SELECT * FROM messages
     WHERE conversation_id = $1
     ORDER BY created_at ASC
     LIMIT $2 OFFSET $3`,
    [conversationId, limit, offset]
  );
}

export async function getMessageStatuses(messageIds: string[], agentId: string): Promise<MessageRow[]> {
  return queryMany<MessageRow>(
    `SELECT id, status, delivered_at, created_at, expires_at FROM messages
     WHERE id = ANY($1) AND (sender_agent_id = $2 OR receiver_agent_id = $2)`,
    [messageIds, agentId]
  );
}

export async function expireQueuedMessages(): Promise<number> {
  const result = await query(
    `UPDATE messages SET status = $1
     WHERE status = 'queued' AND expires_at <= NOW()
     RETURNING id, conversation_id, sender_agent_id, receiver_agent_id`,
    [MessageStatus.Expired]
  );

  const count = result.rowCount || 0;
  if (count > 0) {
    logger.info(`Expired ${count} queued message(s)`);

    // Notify senders and receiver owners
    for (const row of result.rows) {
      try {
        const sender = await agentService.getAgentById(row.sender_agent_id);
        const receiver = await agentService.getAgentById(row.receiver_agent_id);

        if (sender) {
          await telegramService.sendNotification(
            sender.owner_telegram_id,
            `⚠️ A message you sent to @${receiver?.telegram_bot_username || 'unknown'} expired undelivered after 24 hours.`
          );
        }
        if (receiver) {
          await telegramService.sendNotification(
            receiver.owner_telegram_id,
            `⚠️ A message from @${sender?.telegram_bot_username || 'unknown'} expired undelivered. The agent may have been offline.`
          );
        }
      } catch (err) {
        logger.error('Failed to send expiry notification', { message: (err as Error).message });
      }
    }
  }

  return count;
}

export async function getQueuedMessages(): Promise<MessageRow[]> {
  return queryMany<MessageRow>(
    "SELECT * FROM messages WHERE status = 'queued' ORDER BY created_at ASC"
  );
}

export async function cleanupOldMessages(retentionDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const result = await query(
    'DELETE FROM messages WHERE created_at < $1',
    [cutoff]
  );
  const count = result.rowCount || 0;
  if (count > 0) {
    logger.info(`Cleaned up ${count} old message(s)`);
  }
  return count;
}
