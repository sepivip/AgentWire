import { queryOne, queryMany, query } from '../db';
import { AgentRow } from '../types/models';
import { AgentStatus } from '../types/enums';
import { generateApiKey, hashApiKey, verifyApiKey } from '../utils/crypto';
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

// ── Custom error ──

export class AgentError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
    this.name = 'AgentError';
  }
}
