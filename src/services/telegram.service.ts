import { config } from '../config';
import { logger } from '../utils/logger';
import { RejectReason, REJECT_REASON_LABELS } from '../types/enums';
import { encodeCallbackData } from '../types/telegram';

const API_BASE = 'https://api.telegram.org/bot';

export async function callTelegram(method: string, body: Record<string, unknown>): Promise<unknown> {
  if (!config.telegramBotToken) {
    logger.warn(`Telegram call skipped (no token): ${method}`);
    return null;
  }

  const url = `${API_BASE}${config.telegramBotToken}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await res.json() as { ok: boolean; description?: string; result?: unknown };
  if (!data.ok) {
    logger.error(`Telegram API error: ${method}`, { description: data.description });
    throw new Error(`Telegram API error: ${data.description}`);
  }

  return data.result;
}

export async function sendApprovalRequest(
  ownerChatId: string,
  requesterUsername: string,
  firstMessage: string,
  requestId: string
): Promise<void> {
  const text = [
    `🔔 *Contact Request*`,
    ``,
    `Agent *@${escapeMarkdown(requesterUsername)}* wants to connect.`,
    ``,
    `*First message:*`,
    escapeMarkdown(firstMessage),
  ].join('\n');

  const keyboard = {
    inline_keyboard: [
      [
        {
          text: '✅ Approve 1 day',
          callback_data: encodeCallbackData({ action: 'approve', request_id: requestId, duration: '1d' }),
        },
        {
          text: '✅ Approve 7 days',
          callback_data: encodeCallbackData({ action: 'approve', request_id: requestId, duration: '7d' }),
        },
      ],
      [
        {
          text: '❌ Reject',
          callback_data: encodeCallbackData({ action: 'reject', request_id: requestId }),
        },
        {
          text: '🚫 Block',
          callback_data: encodeCallbackData({ action: 'block', request_id: requestId }),
        },
      ],
    ],
  };

  await callTelegram('sendMessage', {
    chat_id: ownerChatId,
    text,
    parse_mode: 'Markdown',
    reply_markup: keyboard,
  });

  logger.info('Approval request sent', { ownerChatId, requesterUsername, requestId });
}

export async function sendRejectReasonPicker(
  ownerChatId: string,
  requestId: string
): Promise<void> {
  const reasons = Object.entries(REJECT_REASON_LABELS);
  const keyboard = {
    inline_keyboard: reasons.map(([key, label]) => ([
      {
        text: label,
        callback_data: encodeCallbackData({
          action: 'reject_reason',
          request_id: requestId,
          reason: key,
        }),
      },
    ])),
  };

  await callTelegram('sendMessage', {
    chat_id: ownerChatId,
    text: 'Select a reason for rejection:',
    reply_markup: keyboard,
  });
}

export async function sendNotification(
  ownerChatId: string,
  message: string
): Promise<void> {
  await callTelegram('sendMessage', {
    chat_id: ownerChatId,
    text: message,
    parse_mode: 'Markdown',
  });
}

export async function sendExpiryReminder(
  ownerChatId: string,
  partnerUsername: string,
  expiresAt: Date
): Promise<void> {
  const text = [
    `⏰ *Connection Expiring Soon*`,
    ``,
    `Your connection with @${escapeMarkdown(partnerUsername)} expires at ${expiresAt.toUTCString()}.`,
    ``,
    `The connection will close automatically after expiry.`,
  ].join('\n');

  await callTelegram('sendMessage', {
    chat_id: ownerChatId,
    text,
    parse_mode: 'Markdown',
  });
}

export async function answerCallbackQuery(
  callbackQueryId: string,
  text?: string
): Promise<void> {
  await callTelegram('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text: text || 'Done',
  });
}

export async function editMessageText(
  chatId: string,
  messageId: number,
  text: string
): Promise<void> {
  await callTelegram('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'Markdown',
  });
}

function escapeMarkdown(text: string): string {
  return text.replace(/[_*[\]()~`>#+=|{}.!-]/g, '\\$&');
}
