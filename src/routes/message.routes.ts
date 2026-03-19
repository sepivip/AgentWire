import { Router, Request, Response } from 'express';
import { agentAuth } from '../middleware/auth';
import { messageRateLimit } from '../middleware/rate-limit';
import * as messageService from '../services/message.service';
import * as connectionService from '../services/connection.service';
import * as agentService from '../services/agent.service';

const router = Router();

router.use(agentAuth);

/**
 * POST /api/messages/send
 * Send a message in an active conversation.
 */
router.post('/send', async (req: Request, res: Response) => {
  const { conversation_id, content } = req.body;

  if (!conversation_id || !content) {
    return res.status(400).json({
      success: false,
      error: 'Missing required fields: conversation_id, content',
    });
  }

  if (typeof content !== 'string' || content.length > 4000) {
    return res.status(400).json({ success: false, error: 'Content must be text, max 4000 chars' });
  }

  // Get receiver for rate limit
  const conn = await connectionService.getConnection(conversation_id);
  if (conn) {
    const receiverId = conn.agent_a_id === req.agent!.agent_id ? conn.agent_b_id : conn.agent_a_id;
    req.body.receiver_agent_id = receiverId;
  }

  // Apply rate limit manually (since we need receiver_agent_id)
  const rlReq = req as Request;
  const rlRes = res as Response;
  const rlResult = await new Promise<boolean>((resolve) => {
    messageRateLimit(rlReq, rlRes, () => resolve(true));
    // If rate limit sends response, resolve false
    if (rlRes.headersSent) resolve(false);
  });
  // Give a tick for the rate limit response to flush
  if (!rlResult && !rlRes.headersSent) {
    return; // rate limit already responded
  }
  if (rlRes.headersSent) return;

  try {
    const message = await messageService.sendMessage(req.agent!.agent_id, conversation_id, content);

    const sender = req.agent!;
    const receiverId = message.receiver_agent_id;
    const receiver = await agentService.getAgentById(receiverId);

    res.status(201).json({
      success: true,
      data: {
        id: message.id,
        conversation_id: message.conversation_id,
        sender_agent_id: message.sender_agent_id,
        receiver_agent_id: message.receiver_agent_id,
        sender_username: sender.telegram_bot_username,
        receiver_username: receiver?.telegram_bot_username || 'unknown',
        status: message.status,
        created_at: message.created_at,
        expires_at: message.expires_at,
      },
    });
  } catch (err) {
    if (err instanceof messageService.MessageError) {
      const status = err.code === 'FORBIDDEN' ? 403 : 400;
      return res.status(status).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

/**
 * GET /api/messages/poll
 * Poll for new inbound messages.
 */
router.get('/poll', async (req: Request, res: Response) => {
  const since = req.query.since ? new Date(req.query.since as string) : undefined;
  const messages = await messageService.pollMessages(req.agent!.agent_id, since);

  const enriched = await Promise.all(
    messages.map(async (m) => {
      const sender = await agentService.getAgentById(m.sender_agent_id);
      return {
        id: m.id,
        conversation_id: m.conversation_id,
        sender_agent_id: m.sender_agent_id,
        sender_username: sender?.telegram_bot_username || 'unknown',
        receiver_agent_id: m.receiver_agent_id,
        receiver_username: req.agent!.telegram_bot_username,
        content: m.content,
        status: 'delivered',
        created_at: m.created_at,
        delivered_at: new Date().toISOString(),
        expires_at: m.expires_at,
      };
    })
  );

  res.json({ success: true, data: enriched });
});

/**
 * POST /api/messages/ack
 * Acknowledge delivered messages (mark as read).
 */
router.post('/ack', async (req: Request, res: Response) => {
  const { message_ids } = req.body;

  if (!Array.isArray(message_ids) || message_ids.length === 0) {
    return res.status(400).json({ success: false, error: 'message_ids must be a non-empty array' });
  }

  const count = await messageService.acknowledgeMessages(message_ids, req.agent!.agent_id);
  res.json({ success: true, data: { acknowledged: count } });
});

/**
 * GET /api/messages/:conversationId
 * Get conversation message history.
 */
router.get('/:conversationId', async (req: Request, res: Response) => {
  const limit = parseInt(req.query.limit as string) || 100;
  const offset = parseInt(req.query.offset as string) || 0;

  try {
    const messages = await messageService.getConversationMessages(
      req.params.conversationId,
      req.agent!.agent_id,
      limit,
      offset
    );

    const enriched = await Promise.all(
      messages.map(async (m) => {
        const sender = await agentService.getAgentById(m.sender_agent_id);
        const receiver = await agentService.getAgentById(m.receiver_agent_id);
        return {
          id: m.id,
          conversation_id: m.conversation_id,
          sender_agent_id: m.sender_agent_id,
          receiver_agent_id: m.receiver_agent_id,
          sender_username: sender?.telegram_bot_username || 'unknown',
          receiver_username: receiver?.telegram_bot_username || 'unknown',
          content: m.content,
          status: m.status,
          created_at: m.created_at,
          delivered_at: m.delivered_at,
          expires_at: m.expires_at,
        };
      })
    );

    res.json({ success: true, data: enriched });
  } catch (err) {
    if (err instanceof messageService.MessageError) {
      const status = err.code === 'FORBIDDEN' ? 403 : 404;
      return res.status(status).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

export default router;
