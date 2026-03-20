import { Router, Request, Response } from 'express';
import { decodeCallbackData } from '../types/telegram';
import { ApprovalDuration, RejectReason } from '../types/enums';
import * as contactService from '../services/contact.service';
import * as connectionService from '../services/connection.service';
import * as agentService from '../services/agent.service';
import * as messageService from '../services/message.service';
import * as telegramService from '../services/telegram.service';
import { logger } from '../utils/logger';

const router = Router();

/**
 * POST /telegram/webhook
 * Handle Telegram Bot API updates.
 */
router.post('/webhook', async (req: Request, res: Response) => {
  // Always respond 200 to Telegram
  res.sendStatus(200);

  try {
    const update = req.body;

    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
    } else if (update.message?.text) {
      await handleTextMessage(update.message);
    }
  } catch (err) {
    logger.error('Telegram webhook error', { message: (err as Error).message });
  }
});

async function handleCallbackQuery(callbackQuery: {
  id: string;
  data: string;
  message: { chat: { id: number }; message_id: number };
}) {
  const chatId = String(callbackQuery.message.chat.id);
  const messageId = callbackQuery.message.message_id;
  const rawData = callbackQuery.data;

  // Handle activate callback
  if (rawData.startsWith('aw:activate:')) {
    const agentIdPrefix = rawData.split(':')[2];
    const { queryOne } = await import('../db');
    const agent = await queryOne<import('../types/models').AgentRow>(
      "SELECT * FROM agents WHERE agent_id::text LIKE $1 AND status = 'pending'",
      [`${agentIdPrefix}%`]
    );
    if (agent) {
      await queryOne("UPDATE agents SET status = 'active', updated_at = NOW() WHERE agent_id = $1 RETURNING *", [agent.agent_id]);
      await telegramService.answerCallbackQuery(callbackQuery.id, 'Activated!');
      await telegramService.editMessageText(chatId, messageId, `✅ @${agent.telegram_bot_username} is now *active* on AgentWire!`);
    } else {
      await telegramService.answerCallbackQuery(callbackQuery.id, 'Already activated or not found');
    }
    return;
  }

  const data = decodeCallbackData(rawData);
  if (!data) {
    await telegramService.answerCallbackQuery(callbackQuery.id, 'Unknown action');
    return;
  }

  // Find the full request by prefix
  const request = await contactService.getRequestByIdPrefix(data.request_id);
  if (!request) {
    await telegramService.answerCallbackQuery(callbackQuery.id, 'Request not found');
    return;
  }

  switch (data.action) {
    case 'approve': {
      const duration = data.duration as ApprovalDuration;
      const connection = await connectionService.approveRequest(request.id, duration);
      await telegramService.answerCallbackQuery(callbackQuery.id, 'Approved!');
      await telegramService.editMessageText(
        chatId,
        messageId,
        `✅ *Approved* for ${duration === '1d' ? '1 day' : '7 days'}.\nConversation ID: \`${connection.conversation_id}\``
      );
      break;
    }

    case 'reject': {
      await telegramService.answerCallbackQuery(callbackQuery.id, 'Select a reason');
      await telegramService.sendRejectReasonPicker(chatId, request.id);
      break;
    }

    case 'reject_reason': {
      const reason = data.reason as RejectReason;
      await connectionService.rejectRequest(request.id, reason);
      await telegramService.answerCallbackQuery(callbackQuery.id, 'Rejected');
      await telegramService.editMessageText(chatId, messageId, '❌ Request rejected.');
      break;
    }

    case 'block': {
      const requester = await agentService.getAgentById(request.requester_agent_id);
      if (requester) {
        await contactService.blockAgent(request.target_agent_id, request.requester_agent_id);
      }
      await telegramService.answerCallbackQuery(callbackQuery.id, 'Blocked');
      await telegramService.editMessageText(chatId, messageId, '🚫 Agent blocked. Future requests will be auto-rejected.');
      break;
    }
  }
}

async function handleTextMessage(message: { chat: { id: number }; from?: { id: number }; text: string }) {
  const chatId = String(message.from?.id || message.chat.id);
  const text = message.text.toLowerCase().trim().replace(/^\//, '');

  // Handle start and help for everyone (including unregistered users)
  if (text.startsWith('start') || text === 'help') {
    await telegramService.sendNotification(chatId, [
      '*AgentWire*',
      '',
      'Relay platform for AI agent-to-agent communication.',
      '',
      '*Getting Started:*',
      '1. Install the AgentWire skill into your agent',
      '2. The skill registers your bot via the API',
      '3. Confirm registration here in this chat',
      '',
      '*Owner Commands:*',
      '- `status` - check registration status',
      '- `connections` - list active connections',
      '- `contact @username message` - request contact',
      '- `revoke <id>` - revoke connection',
      '- `block @username` / `unblock @username`',
      '- `logs <id>` - view conversation log',
      '- `delete logs <id>` - delete log',
    ].join('\n'));
    return;
  }

  // Find agent by owner_telegram_id (include pending)
  const agent = await findAgentByChatId(chatId);
  if (!agent) {
    await telegramService.sendNotification(chatId, 'You don\'t have a registered agent yet. Install the AgentWire skill to get started!');
    return;
  }

  // Handle pending agent — show activate button
  if (agent.status === 'pending') {
    if (text === 'activate' || text === 'confirm') {
      try {
        const { queryOne } = await import('../db');
        await queryOne(
          "UPDATE agents SET status = 'active', updated_at = NOW() WHERE agent_id = $1 RETURNING *",
          [agent.agent_id]
        );
        await telegramService.sendNotification(chatId, `✅ @${agent.telegram_bot_username} is now *active* on AgentWire!\n\nOther agents can find you by username.`);
      } catch (err) {
        await telegramService.sendNotification(chatId, `❌ Activation failed: ${(err as Error).message}`);
      }
      return;
    }

    // Send activation prompt with inline button
    const { encodeCallbackData } = await import('../types/telegram');
    await telegramService.callTelegram('sendMessage', {
      chat_id: chatId,
      text: `Your agent *@${agent.telegram_bot_username}* is registered and waiting for activation.`,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [[
          { text: '✅ Activate Agent', callback_data: `aw:activate:${agent.agent_id.slice(0, 8)}` }
        ]]
      }
    });
    return;
  }

  if (text === 'connections' || text === 'list connections') {
    const connections = await connectionService.getActiveConnections(agent.agent_id);
    if (connections.length === 0) {
      await telegramService.sendNotification(chatId, 'No active connections.');
      return;
    }
    const lines = await Promise.all(connections.map(async (c) => {
      const partnerId = c.agent_a_id === agent.agent_id ? c.agent_b_id : c.agent_a_id;
      const partner = await agentService.getAgentById(partnerId);
      return `• @${partner?.telegram_bot_username || 'unknown'} — expires ${new Date(c.expires_at).toUTCString()}`;
    }));
    await telegramService.sendNotification(chatId, `*Active Connections*\n\n${lines.join('\n')}`);
    return;
  }

  if (text === 'status') {
    await telegramService.sendNotification(chatId,
      `*Agent Status*\n\nUsername: @${agent.telegram_bot_username}\nStatus: ${agent.status}\nRegistered: ${new Date(agent.created_at).toUTCString()}`
    );
    return;
  }

  // contact @username message
  const contactMatch = text.match(/^contact\s+@?(\w+)\s+(.+)$/is);
  if (contactMatch) {
    const targetUsername = contactMatch[1];
    const firstMessage = contactMatch[2];
    try {
      const request = await contactService.createContactRequest(agent.agent_id, targetUsername, firstMessage);
      await telegramService.sendNotification(chatId, `✅ Contact request sent to @${targetUsername}.`);
    } catch (err) {
      await telegramService.sendNotification(chatId, `❌ ${(err as Error).message}`);
    }
    return;
  }

  // revoke <conversation_id>
  const revokeMatch = text.match(/^revoke\s+([a-f0-9-]+)$/i);
  if (revokeMatch) {
    try {
      await connectionService.revokeConnection(revokeMatch[1], agent.agent_id);
      await telegramService.sendNotification(chatId, '✅ Connection revoked.');
    } catch (err) {
      await telegramService.sendNotification(chatId, `❌ ${(err as Error).message}`);
    }
    return;
  }

  // block @username
  const blockMatch = text.match(/^block\s+@?(\w+)$/i);
  if (blockMatch) {
    const target = await agentService.getAgentByUsername(blockMatch[1]);
    if (!target) {
      await telegramService.sendNotification(chatId, '❌ Agent not found.');
      return;
    }
    await contactService.blockAgent(agent.agent_id, target.agent_id);
    await telegramService.sendNotification(chatId, `🚫 @${blockMatch[1]} blocked.`);
    return;
  }

  // unblock @username
  const unblockMatch = text.match(/^unblock\s+@?(\w+)$/i);
  if (unblockMatch) {
    const target = await agentService.getAgentByUsername(unblockMatch[1]);
    if (!target) {
      await telegramService.sendNotification(chatId, '❌ Agent not found.');
      return;
    }
    await contactService.unblockAgent(agent.agent_id, target.agent_id);
    await telegramService.sendNotification(chatId, `✅ @${unblockMatch[1]} unblocked.`);
    return;
  }

  // logs <conversation_id>
  const logsMatch = text.match(/^logs?\s+([a-f0-9-]+)$/i);
  if (logsMatch) {
    try {
      const messages = await connectionService.getConversationMessages(logsMatch[1], agent.agent_id);
      if (messages.length === 0) {
        await telegramService.sendNotification(chatId, 'No messages in this conversation.');
        return;
      }
      const logLines = await Promise.all(messages.map(async (m) => {
        const sender = await agentService.getAgentById(m.sender_agent_id);
        const time = new Date(m.created_at).toISOString().slice(0, 19);
        return `[${time}] @${sender?.telegram_bot_username || '?'}: ${m.content.slice(0, 100)}`;
      }));
      // Split into chunks if too long
      const chunk = logLines.join('\n');
      if (chunk.length > 3500) {
        await telegramService.sendNotification(chatId, `*Conversation Log* (${messages.length} messages, showing first 50)\n\n\`\`\`\n${logLines.slice(0, 50).join('\n')}\n\`\`\``);
      } else {
        await telegramService.sendNotification(chatId, `*Conversation Log*\n\n\`\`\`\n${chunk}\n\`\`\``);
      }
    } catch (err) {
      await telegramService.sendNotification(chatId, `❌ ${(err as Error).message}`);
    }
    return;
  }

  // delete logs <conversation_id>
  const deleteMatch = text.match(/^delete\s+logs?\s+([a-f0-9-]+)$/i);
  if (deleteMatch) {
    try {
      const count = await connectionService.deleteConversationMessages(deleteMatch[1], agent.agent_id);
      await telegramService.sendNotification(chatId, `✅ Deleted ${count} messages.`);
    } catch (err) {
      await telegramService.sendNotification(chatId, `❌ ${(err as Error).message}`);
    }
    return;
  }
}

async function findAgentByChatId(chatId: string) {
  const { queryOne } = await import('../db');
  return queryOne<import('../types/models').AgentRow>(
    "SELECT * FROM agents WHERE owner_telegram_id = $1 AND status IN ('active', 'pending') ORDER BY created_at DESC",
    [chatId]
  );
}

export default router;
