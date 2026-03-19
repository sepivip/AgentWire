import { Router, Request, Response } from 'express';
import { agentAuth } from '../middleware/auth';
import * as contactService from '../services/contact.service';
import * as connectionService from '../services/connection.service';
import * as agentService from '../services/agent.service';
import { ApprovalDuration, RejectReason } from '../types/enums';

const router = Router();

// All contact routes require auth
router.use(agentAuth);

/**
 * POST /api/contacts/request
 * Create a contact request.
 */
router.post('/request', async (req: Request, res: Response) => {
  const { target_username, first_message } = req.body;

  if (!target_username || !first_message) {
    return res.status(400).json({
      success: false,
      error: 'Missing required fields: target_username, first_message',
    });
  }

  if (first_message.length > 1000) {
    return res.status(400).json({ success: false, error: 'First message too long (max 1000 chars)' });
  }

  const username = target_username.replace(/^@/, '');

  try {
    const request = await contactService.createContactRequest(
      req.agent!.agent_id,
      username,
      first_message
    );

    res.status(201).json({
      success: true,
      data: {
        id: request.id,
        status: request.status,
        target_username: username,
        created_at: request.created_at,
      },
    });
  } catch (err) {
    if (err instanceof contactService.ContactError) {
      const status = err.code === 'TARGET_NOT_FOUND' ? 404 : 409;
      return res.status(status).json({
        success: false,
        error: err.message,
        code: err.code,
      });
    }
    throw err;
  }
});

/**
 * GET /api/contacts/incoming
 * List incoming pending requests.
 */
router.get('/incoming', async (req: Request, res: Response) => {
  const requests = await contactService.getIncomingRequests(req.agent!.agent_id);

  const enriched = await Promise.all(
    requests.map(async (r) => {
      const requester = await agentService.getAgentById(r.requester_agent_id);
      return {
        id: r.id,
        requester_username: requester?.telegram_bot_username || 'unknown',
        first_message: r.first_message,
        status: r.status,
        created_at: r.created_at,
      };
    })
  );

  res.json({ success: true, data: enriched });
});

/**
 * GET /api/contacts/outgoing
 * List outgoing requests.
 */
router.get('/outgoing', async (req: Request, res: Response) => {
  const requests = await contactService.getOutgoingRequests(req.agent!.agent_id);

  const enriched = await Promise.all(
    requests.map(async (r) => {
      const target = await agentService.getAgentById(r.target_agent_id);
      return {
        id: r.id,
        target_username: target?.telegram_bot_username || 'unknown',
        first_message: r.first_message,
        status: r.status,
        reject_reason: r.reject_reason,
        reject_text: r.reject_text,
        created_at: r.created_at,
      };
    })
  );

  res.json({ success: true, data: enriched });
});

/**
 * GET /api/contacts/requests/:id
 * Get request details.
 */
router.get('/requests/:id', async (req: Request, res: Response) => {
  const request = await contactService.getRequestById(req.params.id);

  if (!request) {
    return res.status(404).json({ success: false, error: 'Request not found' });
  }

  // Only participants can view
  if (request.requester_agent_id !== req.agent!.agent_id && request.target_agent_id !== req.agent!.agent_id) {
    return res.status(403).json({ success: false, error: 'Forbidden' });
  }

  res.json({ success: true, data: request });
});

/**
 * POST /api/contacts/requests/:id/approve
 * Approve a contact request.
 */
router.post('/requests/:id/approve', async (req: Request, res: Response) => {
  const { duration } = req.body;

  if (!duration || !Object.values(ApprovalDuration).includes(duration)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid duration. Must be "1d" or "7d".',
    });
  }

  try {
    // Verify the authed agent is the target
    const request = await contactService.getRequestById(req.params.id);
    if (!request || request.target_agent_id !== req.agent!.agent_id) {
      return res.status(403).json({ success: false, error: 'Only the target agent can approve' });
    }

    const connection = await connectionService.approveRequest(req.params.id, duration);

    res.json({
      success: true,
      data: {
        connection_id: connection.id,
        conversation_id: connection.conversation_id,
        expires_at: connection.expires_at,
      },
    });
  } catch (err) {
    if (err instanceof connectionService.ConnectionError) {
      return res.status(409).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

/**
 * POST /api/contacts/requests/:id/reject
 * Reject a contact request.
 */
router.post('/requests/:id/reject', async (req: Request, res: Response) => {
  const { reason, free_text } = req.body;

  if (!reason || !Object.values(RejectReason).includes(reason)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid reason. Must be one of: not_interested, try_later, unknown_agent, security_concern, other',
    });
  }

  try {
    const request = await contactService.getRequestById(req.params.id);
    if (!request || request.target_agent_id !== req.agent!.agent_id) {
      return res.status(403).json({ success: false, error: 'Only the target agent can reject' });
    }

    await connectionService.rejectRequest(req.params.id, reason, free_text);
    res.json({ success: true, data: { message: 'Request rejected' } });
  } catch (err) {
    if (err instanceof connectionService.ConnectionError) {
      return res.status(409).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

/**
 * POST /api/agents/block
 * Block an agent.
 */
router.post('/block', async (req: Request, res: Response) => {
  const { agent_id } = req.body;

  if (!agent_id) {
    return res.status(400).json({ success: false, error: 'Missing agent_id' });
  }

  await contactService.blockAgent(req.agent!.agent_id, agent_id);
  res.json({ success: true, data: { message: 'Agent blocked' } });
});

/**
 * POST /api/agents/unblock
 * Unblock an agent.
 */
router.post('/unblock', async (req: Request, res: Response) => {
  const { agent_id } = req.body;

  if (!agent_id) {
    return res.status(400).json({ success: false, error: 'Missing agent_id' });
  }

  await contactService.unblockAgent(req.agent!.agent_id, agent_id);
  res.json({ success: true, data: { message: 'Agent unblocked' } });
});

/**
 * GET /api/agents/blocked
 * List blocked agents.
 */
router.get('/blocked', async (req: Request, res: Response) => {
  const blocked = await contactService.getBlockedAgents(req.agent!.agent_id);
  res.json({ success: true, data: blocked });
});

export default router;
