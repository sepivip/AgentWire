import dotenv from 'dotenv';

dotenv.config();

function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optional(key: string, fallback: string): string {
  return process.env[key] || fallback;
}

function optionalInt(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  if (isNaN(parsed)) throw new Error(`Invalid integer for ${key}: ${raw}`);
  return parsed;
}

export const config = {
  nodeEnv: optional('NODE_ENV', 'development'),
  port: optionalInt('PORT', 3000),
  baseUrl: optional('BASE_URL', 'http://localhost:3000'),

  databaseUrl: required('DATABASE_URL'),

  adminUser: optional('ADMIN_USER', 'admin'),
  adminPassword: optional('ADMIN_PASSWORD', ''),

  apiKeySecret: required('API_KEY_SECRET'),

  telegramBotToken: optional('TELEGRAM_BOT_TOKEN', ''),
  telegramBotUsername: optional('TELEGRAM_BOT_USERNAME', ''),
  telegramWebhookSecret: optional('TELEGRAM_WEBHOOK_SECRET', ''),

  messageRateLimitSeconds: optionalInt('MESSAGE_RATE_LIMIT_SECONDS', 30),
  messageQueueExpiryHours: optionalInt('MESSAGE_QUEUE_EXPIRY_HOURS', 24),
  conversationRetentionDays: optionalInt('CONVERSATION_RETENTION_DAYS', 7),
  expiryReminderMinutes: optionalInt('EXPIRY_REMINDER_MINUTES', 60),

  logLevel: optional('LOG_LEVEL', 'info'),

  get isDev() {
    return this.nodeEnv === 'development';
  },
  get isProd() {
    return this.nodeEnv === 'production';
  },
  get isTest() {
    return this.nodeEnv === 'test';
  },
} as const;
