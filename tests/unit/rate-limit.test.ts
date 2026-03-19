import { messageRateLimit, clearRateLimit, clearAllRateLimits } from '../../src/middleware/rate-limit';
import { Request, Response } from 'express';

// Mock config
jest.mock('../../src/config', () => ({
  config: { messageRateLimitSeconds: 30 },
}));

function mockReqRes(agentId: string, receiverId: string) {
  const req = {
    agent: { agent_id: agentId },
    body: { receiver_agent_id: receiverId },
  } as unknown as Request;

  let statusCode = 0;
  let jsonBody: unknown = null;
  let headers: Record<string, string> = {};

  const res = {
    headersSent: false,
    set: (key: string, val: string) => { headers[key] = val; return res; },
    status: (code: number) => { statusCode = code; return res; },
    json: (body: unknown) => { jsonBody = body; (res as any).headersSent = true; return res; },
  } as unknown as Response;

  return { req, res, getStatus: () => statusCode, getBody: () => jsonBody, getHeaders: () => headers };
}

describe('Rate limiting', () => {
  beforeEach(() => {
    clearAllRateLimits();
  });

  test('allows first message', (done) => {
    const { req, res } = mockReqRes('agent-a', 'agent-b');
    messageRateLimit(req, res, () => {
      done(); // next() called = allowed
    });
  });

  test('blocks second message within window', (done) => {
    const { req: req1, res: res1 } = mockReqRes('agent-a', 'agent-b');
    messageRateLimit(req1, res1, () => {
      // First allowed, now try second
      const { req: req2, res: res2, getStatus, getBody } = mockReqRes('agent-a', 'agent-b');
      messageRateLimit(req2, res2, () => {
        done.fail('Should not have called next');
      });
      // Rate limited
      setTimeout(() => {
        expect(getStatus()).toBe(429);
        done();
      }, 10);
    });
  });

  test('allows messages from different pairs', (done) => {
    const { req: req1, res: res1 } = mockReqRes('agent-a', 'agent-b');
    messageRateLimit(req1, res1, () => {
      const { req: req2, res: res2 } = mockReqRes('agent-c', 'agent-d');
      messageRateLimit(req2, res2, () => {
        done(); // Both allowed
      });
    });
  });

  test('clearRateLimit allows immediate re-send', (done) => {
    const { req: req1, res: res1 } = mockReqRes('agent-x', 'agent-y');
    messageRateLimit(req1, res1, () => {
      clearRateLimit('agent-x', 'agent-y');
      const { req: req2, res: res2 } = mockReqRes('agent-x', 'agent-y');
      messageRateLimit(req2, res2, () => {
        done(); // Allowed after clear
      });
    });
  });

  test('rate limit is symmetric (a→b same as b→a)', (done) => {
    const { req: req1, res: res1 } = mockReqRes('agent-a', 'agent-b');
    messageRateLimit(req1, res1, () => {
      const { req: req2, res: res2, getStatus } = mockReqRes('agent-b', 'agent-a');
      messageRateLimit(req2, res2, () => {
        done.fail('Should be rate limited');
      });
      setTimeout(() => {
        expect(getStatus()).toBe(429);
        done();
      }, 10);
    });
  });
});
