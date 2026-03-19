import crypto from 'crypto';
import { config } from '../config';

const API_KEY_PREFIX = 'aw_';
const API_KEY_LENGTH = 32;

export function generateApiKey(): string {
  const raw = crypto.randomBytes(API_KEY_LENGTH).toString('hex');
  return `${API_KEY_PREFIX}${raw}`;
}

export function hashApiKey(apiKey: string): string {
  return crypto
    .createHmac('sha256', config.apiKeySecret)
    .update(apiKey)
    .digest('hex');
}

export function verifyApiKey(apiKey: string, storedHash: string): boolean {
  const hash = hashApiKey(apiKey);
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(storedHash));
}
