import { Request, Response, NextFunction } from 'express';
import { validateApiKey } from '../services/agent.service';
import { config } from '../config';

/**
 * API key auth for agent-side routes.
 * Requires headers:
 *   Authorization: Bearer <api_key>
 *   X-Agent-Id: <agent_id>
 *   X-Bot-Id: <telegram_bot_id>
 */
export async function agentAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const agentId = req.headers['x-agent-id'] as string | undefined;
  const botId = req.headers['x-bot-id'] as string | undefined;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'Missing Authorization header' });
  }

  if (!agentId || !botId) {
    return res.status(401).json({ success: false, error: 'Missing X-Agent-Id or X-Bot-Id header' });
  }

  const apiKey = authHeader.slice(7);

  let agent;
  try {
    agent = await validateApiKey(agentId, botId, apiKey);
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid credentials' });
  }
  if (!agent) {
    return res.status(401).json({ success: false, error: 'Invalid credentials' });
  }

  req.agent = agent;
  next();
}

/**
 * Admin auth for admin panel routes.
 * Session-based after login.
 */
export function adminAuth(req: Request, res: Response, next: NextFunction) {
  if (req.session?.isAdmin) {
    return next();
  }
  // For API-style admin requests, check basic auth
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Basic ')) {
    const decoded = Buffer.from(authHeader.slice(6), 'base64').toString();
    const [user, pass] = decoded.split(':');
    if (user === config.adminUser && pass === config.adminPassword) {
      return next();
    }
  }
  // Redirect to login for browser requests
  if (req.accepts('html')) {
    return res.redirect('/admin/login');
  }
  res.status(401).json({ success: false, error: 'Admin authentication required' });
}

/**
 * Verify admin login credentials.
 */
export function verifyAdminCredentials(user: string, password: string): boolean {
  return user === config.adminUser && password === config.adminPassword;
}
