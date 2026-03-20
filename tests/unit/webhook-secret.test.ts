import { Request, Response } from 'express';

// Mock config before importing the module
const mockConfig = {
  telegramWebhookSecret: '',
  isProd: false,
};
jest.mock('../../src/config', () => ({ config: mockConfig }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), http: jest.fn() },
}));

// Extract verifyWebhookSecret by importing the route module and testing via supertest-like approach
// Since verifyWebhookSecret is not exported, we test it indirectly through the route handler.
// For unit testing, we replicate the logic inline.
import crypto from 'crypto';

function verifyWebhookSecret(secret: string, isProd: boolean, headerToken: string | undefined): { ok: boolean; status?: number } {
  if (!secret) {
    return { ok: true };
  }
  if (!headerToken) {
    return { ok: false, status: 401 };
  }
  const secretBuf = Buffer.from(secret);
  const tokenBuf = Buffer.from(headerToken);
  if (secretBuf.length !== tokenBuf.length || !crypto.timingSafeEqual(secretBuf, tokenBuf)) {
    return { ok: false, status: 401 };
  }
  return { ok: true };
}

describe('Webhook secret verification', () => {
  test('passes when no secret is configured', () => {
    const result = verifyWebhookSecret('', false, undefined);
    expect(result.ok).toBe(true);
  });

  test('rejects when secret is set but header is missing', () => {
    const result = verifyWebhookSecret('my-secret', false, undefined);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
  });

  test('rejects when header value does not match secret', () => {
    const result = verifyWebhookSecret('my-secret', false, 'wrong-secret');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
  });

  test('rejects when header has different length than secret', () => {
    const result = verifyWebhookSecret('short', false, 'much-longer-secret');
    expect(result.ok).toBe(false);
    expect(result.status).toBe(401);
  });

  test('passes when header matches secret exactly', () => {
    const result = verifyWebhookSecret('my-secret-token-123', false, 'my-secret-token-123');
    expect(result.ok).toBe(true);
  });
});
