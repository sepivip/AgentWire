import { Request, Response, NextFunction } from 'express';
import { config } from '../config';

// In-memory rate limit store: sorted pair key → last message timestamp
const rateLimitStore = new Map<string, number>();

function pairKey(agentA: string, agentB: string): string {
  return [agentA, agentB].sort().join(':');
}

export function messageRateLimit(req: Request, res: Response, next: NextFunction) {
  const senderId = req.agent?.agent_id;
  const receiverId = req.body?.receiver_agent_id;

  if (!senderId || !receiverId) {
    return next(); // Let the route handler validate
  }

  const key = pairKey(senderId, receiverId);
  const now = Date.now();
  const lastSent = rateLimitStore.get(key);
  const limitMs = config.messageRateLimitSeconds * 1000;

  if (lastSent && now - lastSent < limitMs) {
    const retryAfter = Math.ceil((limitMs - (now - lastSent)) / 1000);
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({
      success: false,
      error: `Rate limit: 1 message per ${config.messageRateLimitSeconds} seconds per agent pair`,
      retry_after: retryAfter,
    });
  }

  rateLimitStore.set(key, now);
  next();
}

export function clearRateLimit(agentA: string, agentB: string): void {
  const key = pairKey(agentA, agentB);
  rateLimitStore.delete(key);
}

export function clearAllRateLimits(): void {
  rateLimitStore.clear();
}
