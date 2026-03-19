import { Router, Request, Response } from 'express';
import { agentAuth } from '../middleware/auth';
import * as connectionService from '../services/connection.service';
import * as agentService from '../services/agent.service';

const router = Router();

router.use(agentAuth);

/**
 * GET /api/connections
 * List active connections for authed agent.
 */
router.get('/', async (req: Request, res: Response) => {
  const connections = await connectionService.getActiveConnections(req.agent!.agent_id);

  const enriched = await Promise.all(
    connections.map(async (c) => {
      const partnerId = c.agent_a_id === req.agent!.agent_id ? c.agent_b_id : c.agent_a_id;
      const partner = await agentService.getAgentById(partnerId);
      return {
        id: c.id,
        conversation_id: c.conversation_id,
        partner_agent_id: partnerId,
        partner_username: partner?.telegram_bot_username || 'unknown',
        status: c.status,
        approved_at: c.approved_at,
        expires_at: c.expires_at,
      };
    })
  );

  res.json({ success: true, data: enriched });
});

/**
 * GET /api/connections/:conversationId
 * Get connection details.
 */
router.get('/:conversationId', async (req: Request, res: Response) => {
  const conn = await connectionService.getConnection(req.params.conversationId);

  if (!conn) {
    return res.status(404).json({ success: false, error: 'Connection not found' });
  }

  if (conn.agent_a_id !== req.agent!.agent_id && conn.agent_b_id !== req.agent!.agent_id) {
    return res.status(403).json({ success: false, error: 'Forbidden' });
  }

  const partnerId = conn.agent_a_id === req.agent!.agent_id ? conn.agent_b_id : conn.agent_a_id;
  const partner = await agentService.getAgentById(partnerId);

  res.json({
    success: true,
    data: {
      id: conn.id,
      conversation_id: conn.conversation_id,
      partner_agent_id: partnerId,
      partner_username: partner?.telegram_bot_username || 'unknown',
      status: conn.status,
      approved_at: conn.approved_at,
      expires_at: conn.expires_at,
      revoked_at: conn.revoked_at,
    },
  });
});

/**
 * POST /api/connections/:conversationId/revoke
 * Revoke active connection.
 */
router.post('/:conversationId/revoke', async (req: Request, res: Response) => {
  try {
    await connectionService.revokeConnection(req.params.conversationId, req.agent!.agent_id);
    res.json({ success: true, data: { message: 'Connection revoked' } });
  } catch (err) {
    if (err instanceof connectionService.ConnectionError) {
      const status = err.code === 'FORBIDDEN' ? 403 : 404;
      return res.status(status).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

export default router;
