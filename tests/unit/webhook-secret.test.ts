import { Request, Response } from 'express';

// Mock config before importing
const mockConfig = {
  telegramWebhookSecret: '',
  isProd: false,
};
jest.mock('../../src/config', () => ({ config: mockConfig }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), http: jest.fn() },
}));

// Import the real function after mocks are set up
import { verifyWebhookSecret } from '../../src/routes/telegram.routes';

function makeReqRes(headerToken?: string) {
  const req = {
    get: jest.fn((name: string) => {
      if (name === 'X-Telegram-Bot-Api-Secret-Token') return headerToken;
      return undefined;
    }),
  } as unknown as Request;

  const res = {
    sendStatus: jest.fn(),
  } as unknown as Response;

  return { req, res };
}

describe('Webhook secret verification', () => {
  beforeEach(() => {
    mockConfig.telegramWebhookSecret = '';
    mockConfig.isProd = false;
  });

  test('passes when no secret is configured (dev mode)', () => {
    const { req, res } = makeReqRes();
    expect(verifyWebhookSecret(req, res)).toBe(true);
    expect(res.sendStatus).not.toHaveBeenCalled();
  });

  test('returns 500 when no secret is configured in production', () => {
    mockConfig.isProd = true;
    const { req, res } = makeReqRes();
    expect(verifyWebhookSecret(req, res)).toBe(false);
    expect(res.sendStatus).toHaveBeenCalledWith(500);
  });

  test('rejects when secret is set but header is missing', () => {
    mockConfig.telegramWebhookSecret = 'my-secret';
    const { req, res } = makeReqRes(undefined);
    expect(verifyWebhookSecret(req, res)).toBe(false);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
  });

  test('rejects when header value does not match secret', () => {
    mockConfig.telegramWebhookSecret = 'my-secret';
    const { req, res } = makeReqRes('wrong-secret');
    expect(verifyWebhookSecret(req, res)).toBe(false);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
  });

  test('rejects when header has different length than secret', () => {
    mockConfig.telegramWebhookSecret = 'short';
    const { req, res } = makeReqRes('much-longer-secret');
    expect(verifyWebhookSecret(req, res)).toBe(false);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
  });

  test('passes when header matches secret exactly', () => {
    mockConfig.telegramWebhookSecret = 'my-secret-token-123';
    const { req, res } = makeReqRes('my-secret-token-123');
    expect(verifyWebhookSecret(req, res)).toBe(true);
    expect(res.sendStatus).not.toHaveBeenCalled();
  });
});
