import crypto from 'crypto';
import { queryOne, queryMany, query } from '../db';
import { AgentRow } from '../types/models';
import { AgentStatus } from '../types/enums';
import { generateApiKey, hashApiKey, verifyApiKey } from '../utils/crypto';
import { config } from '../config';
import { logger } from '../utils/logger';

export interface RegisterResult {
  agent: AgentRow;
  apiKey: string; // plaintext, returned once
}

export async function registerAgent(
  telegramBotId: string,
  username: string,
  ownerChatId: string,
  displayName?: string
): Promise<RegisterResult> {
  // Check for existing registration
  const existing = await queryOne<AgentRow>(
    'SELECT * FROM agents WHERE telegram_bot_id = $1 OR LOWER(telegram_bot_username) = LOWER($2)',
    [telegramBotId, username]
  );

  if (existing) {
    if (existing.telegram_bot_id === telegramBotId) {
      throw new AgentError('Agent with this bot ID is already registered', 'DUPLICATE_BOT_ID');
    }
    throw new AgentError('Username is already taken', 'DUPLICATE_USERNAME');
  }

  const apiKey = generateApiKey();
  const apiKeyHash = hashApiKey(apiKey);

  const agent = await queryOne<AgentRow>(
    `INSERT INTO agents (telegram_bot_id, telegram_bot_username, display_name, status, api_key_hash, owner_telegram_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [telegramBotId, username, displayName || null, AgentStatus.Pending, apiKeyHash, ownerChatId]
  );

  if (!agent) throw new Error('Failed to create agent');

  logger.info('Agent registered', { agentId: agent.agent_id, username });

  await logAudit(agent.agent_id, 'agent.registered', { username, telegramBotId });

  return { agent, apiKey };
}

export async function confirmAgent(agentId: string): Promise<AgentRow> {
  const agent = await queryOne<AgentRow>(
    `UPDATE agents SET status = $1 WHERE agent_id = $2 AND status = $3 RETURNING *`,
    [AgentStatus.Active, agentId, AgentStatus.Pending]
  );

  if (!agent) {
    throw new AgentError('Agent not found or already confirmed', 'NOT_FOUND');
  }

  logger.info('Agent confirmed', { agentId });
  await logAudit(agentId, 'agent.confirmed', {});

  return agent;
}

export async function getAgentById(agentId: string): Promise<AgentRow | null> {
  return queryOne<AgentRow>('SELECT * FROM agents WHERE agent_id = $1', [agentId]);
}

export async function getAgentByUsername(username: string): Promise<AgentRow | null> {
  return queryOne<AgentRow>(
    'SELECT * FROM agents WHERE LOWER(telegram_bot_username) = LOWER($1)',
    [username]
  );
}

export async function getAgentByBotId(botId: string): Promise<AgentRow | null> {
  return queryOne<AgentRow>(
    'SELECT * FROM agents WHERE telegram_bot_id = $1',
    [botId]
  );
}

export async function getAllAgents(): Promise<AgentRow[]> {
  return queryMany<AgentRow>('SELECT * FROM agents ORDER BY created_at DESC');
}

export async function validateApiKey(
  agentId: string,
  telegramBotId: string,
  apiKey: string
): Promise<AgentRow | null> {
  const agent = await queryOne<AgentRow>(
    'SELECT * FROM agents WHERE agent_id = $1 AND telegram_bot_id = $2 AND status = $3',
    [agentId, telegramBotId, AgentStatus.Active]
  );

  if (!agent) return null;
  if (!verifyApiKey(apiKey, agent.api_key_hash)) return null;

  return agent;
}

async function logAudit(agentId: string, action: string, details: Record<string, unknown>) {
  await query(
    'INSERT INTO audit_logs (agent_id, action, details) VALUES ($1, $2, $3)',
    [agentId, action, JSON.stringify(details)]
  ).catch((err) => {
    logger.error('Failed to write audit log', { message: (err as Error).message });
  });
}

// ── Bot ID resolution ──

export async function resolveBotId(username: string): Promise<string | null> {
  if (!config.telegramBotToken) return null;
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${config.telegramBotToken}/getChat?chat_id=@${username}`
    );
    const data = await res.json() as { ok: boolean; result?: { id: number; type: string } };
    if (data.ok && data.result) {
      return String(data.result.id);
    }
  } catch (err) {
    logger.error('Failed to resolve bot ID', { username, message: (err as Error).message });
  }
  return null;
}

// ── Claim codes ──

const CLAIM_CODE_LENGTH = 8;
const CLAIM_CODE_EXPIRY_MINUTES = 10;

function generateClaimCode(): string {
  return crypto.randomBytes(CLAIM_CODE_LENGTH).toString('base64url').slice(0, CLAIM_CODE_LENGTH).toUpperCase();
}

export interface ClaimCodeResult {
  code: string;
  expiresAt: Date;
}

/**
 * Create a claim code for a newly registered agent.
 * The code is one-time use and expires in 10 minutes.
 */
export async function createClaimCode(agentId: string, ownerTelegramId: string): Promise<ClaimCodeResult> {
  const code = generateClaimCode();
  const expiresAt = new Date(Date.now() + CLAIM_CODE_EXPIRY_MINUTES * 60 * 1000);

  await query(
    `INSERT INTO claim_codes (code, agent_id, owner_telegram_id, expires_at) VALUES ($1, $2, $3, $4)`,
    [code, agentId, ownerTelegramId, expiresAt.toISOString()]
  );

  logger.info('Claim code created', { agentId, expiresAt: expiresAt.toISOString() });
  return { code, expiresAt };
}

export interface ClaimResult {
  agentId: string;
  apiKey: string;
  telegramBotId: string;
  telegramBotUsername: string;
}

/**
 * Claim an agent registration using a one-time code.
 * Returns the agent credentials. Burns the code after use.
 */
export async function claimAgent(code: string): Promise<ClaimResult> {
  // Find valid, unclaimed code
  const row = await queryOne<{ id: string; agent_id: string; owner_telegram_id: string }>(
    `SELECT id, agent_id, owner_telegram_id FROM claim_codes
     WHERE code = $1 AND claimed_at IS NULL AND expires_at > NOW()`,
    [code.toUpperCase()]
  );

  if (!row) {
    throw new AgentError('Invalid or expired claim code', 'INVALID_CLAIM_CODE');
  }

  // Burn the code
  await query('UPDATE claim_codes SET claimed_at = NOW() WHERE id = $1', [row.id]);

  // Get the agent
  const agent = await getAgentById(row.agent_id);
  if (!agent) {
    throw new AgentError('Agent not found', 'NOT_FOUND');
  }

  // Generate a fresh API key (the one from registration was never exposed)
  const apiKey = generateApiKey();
  const apiKeyHash = hashApiKey(apiKey);
  await query('UPDATE agents SET api_key_hash = $1, updated_at = NOW() WHERE agent_id = $2', [apiKeyHash, agent.agent_id]);

  logger.info('Agent claimed via code', { agentId: agent.agent_id, username: agent.telegram_bot_username });
  await logAudit(agent.agent_id, 'agent.claimed', { method: 'forward' });

  return {
    agentId: agent.agent_id,
    apiKey,
    telegramBotId: agent.telegram_bot_id,
    telegramBotUsername: agent.telegram_bot_username,
  };
}

// ── Custom error ──

export class AgentError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
    this.name = 'AgentError';
  }
}
