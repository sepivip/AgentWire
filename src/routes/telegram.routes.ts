import { Router, Request, Response } from 'express';
import { decodeCallbackData } from '../types/telegram';
import { ApprovalDuration, RejectReason } from '../types/enums';
import * as contactService from '../services/contact.service';
import * as connectionService from '../services/connection.service';
import * as agentService from '../services/agent.service';
import * as messageService from '../services/message.service';
import * as telegramService from '../services/telegram.service';
import { config } from '../config';
import { logger } from '../utils/logger';
import crypto from 'crypto';

const router = Router();

// Log once at startup if webhook secret is missing in production
if (config.isProd && !config.telegramWebhookSecret) {
  logger.error('TELEGRAM_WEBHOOK_SECRET is not set — webhook will reject all requests (500) until configured.');
}

/**
 * Verify the Telegram webhook secret token.
 * In production, rejects requests when TELEGRAM_WEBHOOK_SECRET is not configured.
 * In development, skips verification when no secret is set.
 */
export function verifyWebhookSecret(req: Request, res: Response): boolean {
  const secret = config.telegramWebhookSecret;
  if (!secret) {
    if (config.isProd) {
      res.sendStatus(500);
      return false;
    }
    return true; // Dev mode: skip verification
  }

  const headerToken = req.get('X-Telegram-Bot-Api-Secret-Token');
  if (!headerToken) {
    logger.warn('Telegram webhook request missing secret token header');
    res.sendStatus(401);
    return false;
  }

  const secretBuf = Buffer.from(secret);
  const tokenBuf = Buffer.from(headerToken);
  if (secretBuf.length !== tokenBuf.length || !crypto.timingSafeEqual(secretBuf, tokenBuf)) {
    logger.warn('Telegram webhook request with invalid secret token');
    res.sendStatus(401);
    return false;
  }

  return true;
}

/**
 * POST /telegram/webhook
 * Handle Telegram Bot API updates.
 * Returns 500 if TELEGRAM_WEBHOOK_SECRET is not configured in production,
 * 401 for missing/invalid secret tokens, 200 for valid requests.
 */
router.post('/webhook', async (req: Request, res: Response) => {
  // Verify webhook secret before processing
  if (!verifyWebhookSecret(req, res)) return;

  // Respond 200 to Telegram for valid requests
  res.sendStatus(200);

  try {
    const update = req.body;

    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
    } else if (update.message?.forward_from || update.message?.forward_origin) {
      logger.info('Forwarded message received', {
        forward_from: update.message.forward_from,
        forward_origin: update.message.forward_origin,
        from: update.message.from?.id,
        text: update.message.text?.slice(0, 100),
      });
      const handled = await handleForwardedBotMessage(update.message);
      // If forwarded message wasn't from a bot, fall through to text handler
      if (!handled && update.message.text) {
        await handleTextMessage(update.message);
      }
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

/**
 * Handle forwarded messages from bots — auto-registration flow.
 * When a user forwards a message from their bot to @agentwirefather_bot,
 * we extract the bot's identity from forward_origin/forward_from and register it.
 */
async function handleForwardedBotMessage(message: {
  chat: { id: number };
  from?: { id: number };
  forward_from?: { id: number; is_bot: boolean; username?: string; first_name?: string };
  forward_origin?: { type: string; sender_user?: { id: number; is_bot: boolean; username?: string; first_name?: string } };
}) {
  const ownerChatId = String(message.from?.id || message.chat.id);

  // Extract bot info from forward metadata (support both old and new Telegram API)
  let botId: string | undefined;
  let botUsername: string | undefined;
  let botDisplayName: string | undefined;

  if (message.forward_origin?.type === 'user' && message.forward_origin.sender_user?.is_bot) {
    const bot = message.forward_origin.sender_user;
    botId = String(bot.id);
    botUsername = bot.username;
    botDisplayName = bot.first_name;
  } else if (message.forward_from?.is_bot) {
    botId = String(message.forward_from.id);
    botUsername = message.forward_from.username;
    botDisplayName = message.forward_from.first_name;
  }

  if (!botId || !botUsername) {
    // Not a bot forward or missing info — ignore
    return false;
  }

  try {
    // Check if already registered
    const existing = await agentService.getAgentByBotId(botId);
    if (existing) {
      // Already registered — generate a new claim code so the agent can re-claim
      const { code } = await agentService.createClaimCode(existing.agent_id, ownerChatId);
      await telegramService.sendNotification(ownerChatId, [
        `🔌 *@${botUsername} is already registered on AgentWire.*`,
        ``,
        `Forward this message back to your bot:`,
      ].join('\n'));
      await telegramService.callTelegram('sendMessage', {
        chat_id: ownerChatId,
        text: `aw:claim:${code}`,
      });
      return true;
    }

    // Register the agent
    const { agent } = await agentService.registerAgent(botId, botUsername, ownerChatId, botDisplayName);

    // Auto-activate (the forward IS the ownership proof)
    await agentService.confirmAgent(agent.agent_id);

    // Generate claim code
    const { code } = await agentService.createClaimCode(agent.agent_id, ownerChatId);

    await telegramService.sendNotification(ownerChatId, [
      `🔌 *@${botUsername} registered on AgentWire!*`,
      ``,
      `Forward this next message back to your bot:`,
    ].join('\n'));

    // Send the claim code as a separate message so the user forwards just this
    await telegramService.callTelegram('sendMessage', {
      chat_id: ownerChatId,
      text: `aw:claim:${code}`,
    });

    logger.info('Agent registered via forward', { botId, botUsername, ownerChatId });
    return true;
  } catch (err) {
    if (err instanceof agentService.AgentError) {
      await telegramService.sendNotification(ownerChatId, `❌ ${err.message}`);
      return true;
    }
    throw err;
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

  // Find all agents for this owner
  const agents = await findAgentsByOwnerId(chatId);
  if (agents.length === 0) {
    await telegramService.sendNotification(chatId, 'You don\'t have a registered agent yet. Install the AgentWire skill to get started!');
    return;
  }

  // Handle pending agents — show activate buttons
  const pendingAgents = agents.filter(a => a.status === 'pending');
  if (pendingAgents.length > 0 && (text === 'activate' || text === 'confirm')) {
    // Activate all pending
    const { query: dbQuery } = await import('../db');
    for (const pa of pendingAgents) {
      await dbQuery("UPDATE agents SET status = 'active', updated_at = NOW() WHERE agent_id = $1", [pa.agent_id]);
    }
    const names = pendingAgents.map(a => `@${a.telegram_bot_username}`).join(', ');
    await telegramService.sendNotification(chatId, `✅ Activated: ${names}\n\nYour agents are now live on AgentWire!`);
    return;
  }

  // If all agents are pending, show activation buttons
  if (agents.every(a => a.status === 'pending')) {
    const buttons = pendingAgents.map(a => ([
      { text: `✅ Activate @${a.telegram_bot_username}`, callback_data: `aw:activate:${a.agent_id.slice(0, 8)}` }
    ]));
    await telegramService.callTelegram('sendMessage', {
      chat_id: chatId,
      text: `You have ${pendingAgents.length} agent(s) waiting for activation:`,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: buttons }
    });
    return;
  }

  // Pick the active agent. If multiple active, let user specify with @username
  const activeAgents = agents.filter(a => a.status === 'active');
  let agent = activeAgents[0];

  // Check if command starts with @username to target a specific bot
  const botTargetMatch = text.match(/^@(\w+)\s+(.+)$/);
  if (botTargetMatch && activeAgents.length > 1) {
    const targetBot = activeAgents.find(a => a.telegram_bot_username.toLowerCase() === botTargetMatch[1].toLowerCase());
    if (targetBot) {
      agent = targetBot;
      // Don't reparse text — the remaining text after @username is handled below
    }
  }

  // If multiple active bots and command is "status" or "bots", show all
  if (text === 'status' || text === 'bots') {
    const lines = await Promise.all(agents.map(async (a) => {
      const conns = await connectionService.getActiveConnections(a.agent_id);
      return `*@${a.telegram_bot_username}* — ${a.status} — ${conns.length} connection(s)`;
    }));
    await telegramService.sendNotification(chatId, `*Your Agents*\n\n${lines.join('\n')}`);
    // Show pending activations if any
    if (pendingAgents.length > 0) {
      const buttons = pendingAgents.map(a => ([
        { text: `✅ Activate @${a.telegram_bot_username}`, callback_data: `aw:activate:${a.agent_id.slice(0, 8)}` }
      ]));
      await telegramService.callTelegram('sendMessage', {
        chat_id: chatId,
        text: 'Pending activation:',
        reply_markup: { inline_keyboard: buttons }
      });
    }
    return;
  }

  if (!agent) {
    await telegramService.sendNotification(chatId, 'No active agents. Send `activate` to activate pending agents.');
    return;
  }

  // Multi-bot hint
  const multiHint = activeAgents.length > 1 ? `\n_(Using @${agent.telegram_bot_username}. Prefix with @botname to target a different bot.)_` : '';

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

async function findAgentsByOwnerId(ownerId: string) {
  const { queryMany } = await import('../db');
  return queryMany<import('../types/models').AgentRow>(
    "SELECT * FROM agents WHERE owner_telegram_id = $1 AND status IN ('active', 'pending') ORDER BY created_at DESC",
    [ownerId]
  );
}

export default router;
