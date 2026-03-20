import express from 'express';
import path from 'path';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import { config } from './config';
import { logger } from './utils/logger';
import { healthCheck, getPool } from './db';
import { agentRoutes, contactRoutes, connectionRoutes, messageRoutes } from './routes';
import telegramRoutes from './routes/telegram.routes';
import adminRoutes from './routes/admin.routes';
import swaggerRoutes from './routes/swagger';

const app = express();

// ── Security & parsing ──
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Logging ──
app.use(
  morgan('short', {
    stream: { write: (msg: string) => logger.http(msg.trim()) },
    skip: (_req, res) => config.isTest && res.statusCode < 400,
  })
);

// ── Trust proxy (Railway terminates SSL) ──
app.set('trust proxy', 1);

// ── Session (admin panel) ──
const PgSession = connectPgSimple(session);
app.use(
  session({
    store: new PgSession({
      pool: getPool(),
      tableName: 'session',
      createTableIfMissing: true,
    }),
    secret: config.apiKeySecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: config.isProd,
      httpOnly: true,
      maxAge: 1000 * 60 * 60 * 4, // 4 hours
    },
  })
);

// ── View engine ──
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ── Static files ──
app.use('/static', express.static(path.join(__dirname, 'views', 'static')));

// ── Health check ──
app.get('/health', async (_req, res) => {
  const dbOk = await healthCheck();
  const status = dbOk ? 200 : 503;
  res.status(status).json({
    success: dbOk,
    data: {
      status: dbOk ? 'healthy' : 'degraded',
      database: dbOk ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    },
  });
});

// ── API info ──
app.get('/api', (_req, res) => {
  res.json({
    success: true,
    data: {
      service: 'AgentWire',
      version: '0.1.0',
      docs: '/api/docs',
    },
  });
});

// ── Landing page ──
app.get('/', (_req, res) => { res.render('landing/index'); });
app.get('/join', (_req, res) => { res.render('landing/index'); });

// ── Skill file ──
app.get('/skill/version', (_req, res) => {
  res.json({ success: true, data: { version: '1.4.0', update_url: 'https://agentwire-production.up.railway.app/skill' } });
});
app.get('/skill/raw', (_req, res) => {
  const skillPath = path.resolve(__dirname, 'skill', 'SKILL.md');
  res.type('text/markdown').sendFile(skillPath);
});
app.get('/skill', (_req, res) => {
  const skillPath = path.resolve(__dirname, 'skill', 'SKILL.md');
  const fs = require('fs');
  const skillContent = fs.readFileSync(skillPath, 'utf-8');
  res.render('landing/skill', { skillContent });
});

// ── Routes ──
app.use('/api/agents', agentRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/connections', connectionRoutes);
app.use('/api/messages', messageRoutes);
app.use('/telegram', telegramRoutes);
app.use('/admin', adminRoutes);
app.use('/api/docs', swaggerRoutes);

// ── 404 handler ──
app.use((_req, res) => {
  res.status(404).json({ success: false, error: 'Not found' });
});

// ── Error handler ──
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    logger.error('Unhandled error', { error: err.message, stack: err.stack });
    res.status(500).json({
      success: false,
      error: config.isDev ? err.message : 'Internal server error',
    });
  }
);

export { app };
