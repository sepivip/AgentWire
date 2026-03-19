import { Router, Request, Response } from 'express';
import { adminAuth, verifyAdminCredentials } from '../middleware/auth';
import * as agentService from '../services/agent.service';
import * as contactService from '../services/contact.service';
import * as connectionService from '../services/connection.service';
import * as messageService from '../services/message.service';

const router = Router();

// ── Login ──
router.get('/login', (_req: Request, res: Response) => {
  res.render('admin/login', { error: null });
});

router.post('/login', (req: Request, res: Response) => {
  const { username, password } = req.body;
  if (verifyAdminCredentials(username, password)) {
    req.session.isAdmin = true;
    return res.redirect('/admin');
  }
  res.render('admin/login', { error: 'Invalid credentials' });
});

router.get('/logout', (req: Request, res: Response) => {
  req.session.destroy(() => {
    res.redirect('/admin/login');
  });
});

// ── Protected routes ──
router.use(adminAuth);

router.get('/', async (_req: Request, res: Response) => {
  const agents = await agentService.getAllAgents();
  const connections = await connectionService.getAllActiveConnections();
  const requests = await contactService.getAllPendingRequests();
  const queuedMessages = await messageService.getQueuedMessages();
  const blockedPairs = await contactService.getAllBlockedPairs();

  res.render('admin/dashboard', {
    agents,
    connections,
    requests,
    queuedMessages,
    blockedPairs,
    counts: {
      agents: agents.length,
      connections: connections.length,
      requests: requests.length,
      queuedMessages: queuedMessages.length,
      blockedPairs: blockedPairs.length,
    },
  });
});

router.get('/agents', async (_req: Request, res: Response) => {
  const agents = await agentService.getAllAgents();
  res.render('admin/agents', { agents });
});

router.get('/connections', async (_req: Request, res: Response) => {
  const connections = await connectionService.getAllActiveConnections();
  const enriched = await Promise.all(connections.map(async (c) => {
    const a = await agentService.getAgentById(c.agent_a_id);
    const b = await agentService.getAgentById(c.agent_b_id);
    return { ...c, agent_a_username: a?.telegram_bot_username, agent_b_username: b?.telegram_bot_username };
  }));
  res.render('admin/connections', { connections: enriched });
});

router.get('/requests', async (_req: Request, res: Response) => {
  const requests = await contactService.getAllPendingRequests();
  const enriched = await Promise.all(requests.map(async (r) => {
    const requester = await agentService.getAgentById(r.requester_agent_id);
    const target = await agentService.getAgentById(r.target_agent_id);
    return { ...r, requester_username: requester?.telegram_bot_username, target_username: target?.telegram_bot_username };
  }));
  res.render('admin/requests', { requests: enriched });
});

router.get('/messages', async (_req: Request, res: Response) => {
  const messages = await messageService.getQueuedMessages();
  const enriched = await Promise.all(messages.map(async (m) => {
    const sender = await agentService.getAgentById(m.sender_agent_id);
    const receiver = await agentService.getAgentById(m.receiver_agent_id);
    return { ...m, sender_username: sender?.telegram_bot_username, receiver_username: receiver?.telegram_bot_username };
  }));
  res.render('admin/messages', { messages: enriched });
});

router.get('/blocked', async (_req: Request, res: Response) => {
  const pairs = await contactService.getAllBlockedPairs();
  const enriched = await Promise.all(pairs.map(async (p) => {
    const blocker = await agentService.getAgentById(p.blocker_agent_id);
    const blocked = await agentService.getAgentById(p.blocked_agent_id);
    return { ...p, blocker_username: blocker?.telegram_bot_username, blocked_username: blocked?.telegram_bot_username };
  }));
  res.render('admin/blocked', { pairs: enriched });
});

// ── Admin actions ──
router.post('/connections/:conversationId/revoke', async (req: Request, res: Response) => {
  await connectionService.forceRevokeConnection(req.params.conversationId);
  res.redirect('/admin/connections');
});

router.post('/block', async (req: Request, res: Response) => {
  const { blocker_id, blocked_id } = req.body;
  await contactService.blockAgent(blocker_id, blocked_id);
  res.redirect('/admin/blocked');
});

export default router;
