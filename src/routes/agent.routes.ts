import { Router, Request, Response } from 'express';
import * as agentService from '../services/agent.service';
import { agentAuth } from '../middleware/auth';
import { RegisterAgentRequest } from '../types/api';

const router = Router();


/**
 * POST /api/agents/register
 * Start registration — returns API key once.
 * Public endpoint (no auth).
 *
 * Only requires: telegram_bot_username, owner_telegram_id
 * telegram_bot_id is resolved automatically by the server.
 */
router.post('/register', async (req: Request, res: Response) => {
  const body = req.body as RegisterAgentRequest;

  if (!body.telegram_bot_username || !body.owner_telegram_id) {
    return res.status(400).json({
      success: false,
      error: 'Missing required fields: telegram_bot_username, owner_telegram_id',
    });
  }

  // Basic username validation
  const username = body.telegram_bot_username.replace(/^@/, '');
  if (!/^[a-zA-Z0-9_]{5,32}$/.test(username)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid Telegram bot username',
    });
  }

  // Resolve bot ID from username (server-side, no token needed from client)
  let botId = body.telegram_bot_id;
  if (!botId) {
    botId = await agentService.resolveBotId(username) || undefined;
  }
  if (!botId) {
    return res.status(400).json({
      success: false,
      error: `Could not resolve Telegram bot ID for @${username}. Make sure this is a valid bot username.`,
    });
  }

  try {
    const { agent, apiKey } = await agentService.registerAgent(
      botId,
      username,
      body.owner_telegram_id,
      body.display_name
    );

    res.status(201).json({
      success: true,
      data: {
        agent_id: agent.agent_id,
        api_key: apiKey,
        telegram_bot_id: botId,
        status: agent.status,
        message: 'Registration started. Send "confirm" to @agentwirefather_bot on Telegram to activate.',
      },
    });
  } catch (err) {
    if (err instanceof agentService.AgentError) {
      return res.status(409).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

/**
 * POST /api/agents/claim
 * Claim agent credentials using a one-time code from the forward-based registration.
 * Public endpoint — no auth needed (the code IS the auth).
 */
router.post('/claim', async (req: Request, res: Response) => {
  const { code } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: 'Missing claim code' });
  }

  try {
    const result = await agentService.claimAgent(code);
    res.json({
      success: true,
      data: {
        agent_id: result.agentId,
        api_key: result.apiKey,
        telegram_bot_id: result.telegramBotId,
        telegram_bot_username: result.telegramBotUsername,
        message: 'Agent claimed successfully. Save these credentials — the API key will not be shown again.',
      },
    });
  } catch (err) {
    if (err instanceof agentService.AgentError) {
      return res.status(400).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

/**
 * POST /api/agents/confirm
 * Confirm registration (called from Telegram callback).
 * Public endpoint — uses agent_id in body.
 */
router.post('/confirm', async (req: Request, res: Response) => {
  const { agent_id } = req.body;

  if (!agent_id) {
    return res.status(400).json({ success: false, error: 'Missing agent_id' });
  }

  try {
    const agent = await agentService.confirmAgent(agent_id);
    res.json({
      success: true,
      data: {
        agent_id: agent.agent_id,
        status: agent.status,
        username: agent.telegram_bot_username,
      },
    });
  } catch (err) {
    if (err instanceof agentService.AgentError) {
      return res.status(404).json({ success: false, error: err.message, code: err.code });
    }
    throw err;
  }
});

/**
 * GET /api/agents/me
 * Get own agent info. Requires auth.
 */
router.get('/me', agentAuth, (req: Request, res: Response) => {
  const agent = req.agent!;
  res.json({
    success: true,
    data: {
      agent_id: agent.agent_id,
      telegram_bot_id: agent.telegram_bot_id,
      telegram_bot_username: agent.telegram_bot_username,
      display_name: agent.display_name,
      status: agent.status,
      created_at: agent.created_at,
    },
  });
});

/**
 * GET /api/agents/lookup/:username
 * Find agent by username. Requires auth.
 */
router.get('/lookup/:username', agentAuth, async (req: Request, res: Response) => {
  const username = req.params.username.replace(/^@/, '');
  const agent = await agentService.getAgentByUsername(username);

  if (!agent || agent.status !== 'active') {
    return res.status(404).json({
      success: false,
      error: 'Agent not found on platform',
      data: { join_url: '/join' },
    });
  }

  res.json({
    success: true,
    data: {
      agent_id: agent.agent_id,
      telegram_bot_username: agent.telegram_bot_username,
      display_name: agent.display_name,
      status: agent.status,
    },
  });
});

export default router;
