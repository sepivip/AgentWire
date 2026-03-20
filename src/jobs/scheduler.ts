import * as connectionService from '../services/connection.service';
import * as messageService from '../services/message.service';
import * as agentService from '../services/agent.service';
import * as telegramService from '../services/telegram.service';
import { config } from '../config';
import { logger } from '../utils/logger';
import { query } from '../db';
import { ContactRequestStatus } from '../types/enums';

const intervals: NodeJS.Timeout[] = [];
const remindedConnections = new Set<string>(); // Track already-reminded

export function startScheduler() {
  logger.info('Starting scheduler...');

  // 1. Connection expiry — every 60s
  intervals.push(setInterval(async () => {
    try {
      const count = await connectionService.expireConnections();
      if (count > 0) logger.info(`Scheduler: expired ${count} connections`);
    } catch (err) {
      logger.error('Scheduler: connection expiry failed', { message: (err as Error).message });
    }
  }, 60_000));

  // 2. Expiry reminder — every 60s
  intervals.push(setInterval(async () => {
    try {
      const expiring = await connectionService.getExpiringConnections(config.expiryReminderMinutes);
      for (const conn of expiring) {
        if (remindedConnections.has(conn.id)) continue;
        remindedConnections.add(conn.id);

        // Notify both agents
        for (const agentId of [conn.agent_a_id, conn.agent_b_id]) {
          const agent = await agentService.getAgentById(agentId);
          const partnerId = agentId === conn.agent_a_id ? conn.agent_b_id : conn.agent_a_id;
          const partner = await agentService.getAgentById(partnerId);

          if (agent && partner) {
            try {
              await telegramService.sendExpiryReminder(
                agent.owner_telegram_id,
                partner.telegram_bot_username,
                conn.expires_at
              );
            } catch (err) {
              logger.error('Failed to send expiry reminder', { message: (err as Error).message });
            }
          }
        }
      }
    } catch (err) {
      logger.error('Scheduler: expiry reminder failed', { message: (err as Error).message });
    }
  }, 60_000));

  // 3. Message queue expiry — every 5 min
  intervals.push(setInterval(async () => {
    try {
      const count = await messageService.expireQueuedMessages();
      if (count > 0) logger.info(`Scheduler: expired ${count} queued messages`);
    } catch (err) {
      logger.error('Scheduler: message queue expiry failed', { message: (err as Error).message });
    }
  }, 5 * 60_000));

  // 4. Conversation cleanup — every hour
  intervals.push(setInterval(async () => {
    try {
      const count = await messageService.cleanupOldMessages(config.conversationRetentionDays);
      if (count > 0) logger.info(`Scheduler: cleaned up ${count} old messages`);
    } catch (err) {
      logger.error('Scheduler: conversation cleanup failed', { message: (err as Error).message });
    }
  }, 60 * 60_000));

  // 5. Expired contact request cleanup — every hour
  intervals.push(setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const result = await query(
        "UPDATE contact_requests SET status = $1 WHERE status = 'pending' AND created_at < $2",
        [ContactRequestStatus.Expired, cutoff]
      );
      const count = result.rowCount || 0;
      if (count > 0) logger.info(`Scheduler: expired ${count} old contact requests`);
    } catch (err) {
      logger.error('Scheduler: request cleanup failed', { message: (err as Error).message });
    }
  }, 60 * 60_000));

  logger.info('Scheduler started with 5 jobs');
}

export function stopScheduler() {
  for (const interval of intervals) {
    clearInterval(interval);
  }
  intervals.length = 0;
  remindedConnections.clear();
  logger.info('Scheduler stopped');
}
