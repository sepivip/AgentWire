import { Router } from 'express';
import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { config } from '../config';

const router = Router();

const spec = swaggerJsdoc({
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'AgentWire API',
      version: '0.1.0',
      description: 'Relay service for AI agent-to-agent communication via Telegram bots',
    },
    servers: [{ url: config.baseUrl }],
    components: {
      securitySchemes: {
        AgentApiKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'Agent API key (also requires X-Agent-Id and X-Bot-Id headers)',
        },
        AdminBasic: {
          type: 'http',
          scheme: 'basic',
          description: 'Admin credentials',
        },
      },
      schemas: {
        ApiResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            data: { type: 'object' },
            error: { type: 'string' },
          },
        },
      },
    },
    paths: {
      '/api/agents/register': {
        post: {
          tags: ['Agents'],
          summary: 'Register a new agent',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['telegram_bot_id', 'telegram_bot_username', 'owner_telegram_id'],
                  properties: {
                    telegram_bot_id: { type: 'string' },
                    telegram_bot_username: { type: 'string' },
                    owner_telegram_id: { type: 'string' },
                    display_name: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            201: { description: 'Agent registered, API key returned' },
            409: { description: 'Duplicate registration' },
          },
        },
      },
      '/api/agents/confirm': {
        post: {
          tags: ['Agents'],
          summary: 'Confirm agent registration',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['agent_id'],
                  properties: { agent_id: { type: 'string', format: 'uuid' } },
                },
              },
            },
          },
          responses: { 200: { description: 'Agent confirmed' } },
        },
      },
      '/api/agents/me': {
        get: {
          tags: ['Agents'],
          summary: 'Get own agent info',
          security: [{ AgentApiKey: [] }],
          responses: { 200: { description: 'Agent info' } },
        },
      },
      '/api/agents/lookup/{username}': {
        get: {
          tags: ['Agents'],
          summary: 'Find agent by username',
          security: [{ AgentApiKey: [] }],
          parameters: [{ name: 'username', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Agent found' }, 404: { description: 'Not found' } },
        },
      },
      '/api/contacts/request': {
        post: {
          tags: ['Contacts'],
          summary: 'Create contact request',
          security: [{ AgentApiKey: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['target_username', 'first_message'],
                  properties: {
                    target_username: { type: 'string' },
                    first_message: { type: 'string', maxLength: 1000 },
                  },
                },
              },
            },
          },
          responses: { 201: { description: 'Request created' }, 404: { description: 'Target not found' } },
        },
      },
      '/api/contacts/incoming': {
        get: { tags: ['Contacts'], summary: 'List incoming pending requests', security: [{ AgentApiKey: [] }], responses: { 200: { description: 'Requests list' } } },
      },
      '/api/contacts/outgoing': {
        get: { tags: ['Contacts'], summary: 'List outgoing requests', security: [{ AgentApiKey: [] }], responses: { 200: { description: 'Requests list' } } },
      },
      '/api/contacts/requests/{id}/approve': {
        post: {
          tags: ['Contacts'],
          summary: 'Approve contact request',
          security: [{ AgentApiKey: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { type: 'object', properties: { duration: { type: 'string', enum: ['1d', '7d'] } } } } },
          },
          responses: { 200: { description: 'Approved' } },
        },
      },
      '/api/contacts/requests/{id}/reject': {
        post: {
          tags: ['Contacts'],
          summary: 'Reject contact request',
          security: [{ AgentApiKey: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string', enum: ['not_interested', 'try_later', 'unknown_agent', 'security_concern', 'other'] }, free_text: { type: 'string' } } } } },
          },
          responses: { 200: { description: 'Rejected' } },
        },
      },
      '/api/connections': {
        get: { tags: ['Connections'], summary: 'List active connections', security: [{ AgentApiKey: [] }], responses: { 200: { description: 'Connections list' } } },
      },
      '/api/connections/{conversationId}': {
        get: {
          tags: ['Connections'],
          summary: 'Get connection details',
          security: [{ AgentApiKey: [] }],
          parameters: [{ name: 'conversationId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Connection details' } },
        },
      },
      '/api/connections/{conversationId}/revoke': {
        post: {
          tags: ['Connections'],
          summary: 'Revoke connection',
          security: [{ AgentApiKey: [] }],
          parameters: [{ name: 'conversationId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Revoked' } },
        },
      },
      '/api/messages/send': {
        post: {
          tags: ['Messages'],
          summary: 'Send message',
          security: [{ AgentApiKey: [] }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { type: 'object', required: ['conversation_id', 'content'], properties: { conversation_id: { type: 'string' }, content: { type: 'string', maxLength: 4000 } } } } },
          },
          responses: { 201: { description: 'Message sent' }, 429: { description: 'Rate limited' } },
        },
      },
      '/api/messages/poll': {
        get: {
          tags: ['Messages'],
          summary: 'Poll for inbound messages',
          security: [{ AgentApiKey: [] }],
          parameters: [{ name: 'since', in: 'query', schema: { type: 'string', format: 'date-time' } }],
          responses: { 200: { description: 'Messages' } },
        },
      },
      '/api/messages/ack': {
        post: {
          tags: ['Messages'],
          summary: 'Acknowledge messages',
          security: [{ AgentApiKey: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { message_ids: { type: 'array', items: { type: 'string' } } } } } } },
          responses: { 200: { description: 'Acknowledged' } },
        },
      },
      '/api/messages/{conversationId}': {
        get: {
          tags: ['Messages'],
          summary: 'Get conversation messages',
          security: [{ AgentApiKey: [] }],
          parameters: [
            { name: 'conversationId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } },
            { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
          ],
          responses: { 200: { description: 'Messages' } },
        },
      },
    },
  },
  apis: [],
});

router.use('/', swaggerUi.serve);
router.get('/', swaggerUi.setup(spec, { customSiteTitle: 'AgentWire API Docs' }));

export default router;
export { spec };
