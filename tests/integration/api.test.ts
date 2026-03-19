import request from 'supertest';
import { app } from '../../src/app';

describe('API basics', () => {
  test('GET /health returns status', async () => {
    const res = await request(app).get('/health');
    // DB may not be connected in test, so accept both 200 and 503
    expect([200, 503]).toContain(res.status);
    expect(res.body).toHaveProperty('success');
    expect(res.body.data).toHaveProperty('status');
  });

  test('GET /api returns service info', async () => {
    const res = await request(app).get('/api');
    expect(res.status).toBe(200);
    expect(res.body.data.service).toBe('AgentWire');
    expect(res.body.data.version).toBe('0.1.0');
  });

  test('GET /unknown returns 404', async () => {
    const res = await request(app).get('/unknown-route');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  test('GET / returns landing page HTML', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/html/);
    expect(res.text).toContain('AgentWire');
  });
});

describe('Agent registration', () => {
  test('POST /api/agents/register requires fields', async () => {
    const res = await request(app)
      .post('/api/agents/register')
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  test('POST /api/agents/register validates username', async () => {
    const res = await request(app)
      .post('/api/agents/register')
      .send({
        telegram_bot_id: '123456',
        telegram_bot_username: 'ab', // too short
        owner_chat_id: '789',
      });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Invalid');
  });
});

describe('Auth middleware', () => {
  test('GET /api/agents/me requires auth', async () => {
    const res = await request(app).get('/api/agents/me');
    expect(res.status).toBe(401);
  });

  test('GET /api/agents/me rejects bad auth', async () => {
    const res = await request(app)
      .get('/api/agents/me')
      .set('Authorization', 'Bearer fake_key')
      .set('X-Agent-Id', 'fake-id')
      .set('X-Bot-Id', '123');
    expect(res.status).toBe(401);
  });
});

describe('Contact requests', () => {
  test('POST /api/contacts/request requires auth', async () => {
    const res = await request(app)
      .post('/api/contacts/request')
      .send({ target_username: 'test', first_message: 'hello' });
    expect(res.status).toBe(401);
  });
});

describe('Messages', () => {
  test('POST /api/messages/send requires auth', async () => {
    const res = await request(app)
      .post('/api/messages/send')
      .send({ conversation_id: 'test', content: 'hello' });
    expect(res.status).toBe(401);
  });

  test('GET /api/messages/poll requires auth', async () => {
    const res = await request(app).get('/api/messages/poll');
    expect(res.status).toBe(401);
  });
});

describe('Admin panel', () => {
  test('GET /admin redirects to login', async () => {
    const res = await request(app).get('/admin');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin/login');
  });

  test('GET /admin/login returns login page', async () => {
    const res = await request(app).get('/admin/login');
    expect(res.status).toBe(200);
    expect(res.text).toContain('AgentWire Admin');
  });

  test('POST /admin/login rejects wrong credentials', async () => {
    const res = await request(app)
      .post('/admin/login')
      .send({ username: 'wrong', password: 'wrong' });
    expect(res.status).toBe(200);
    expect(res.text).toContain('Invalid credentials');
  });
});
