import { app } from './app';
import { config } from './config';
import { logger } from './utils/logger';
import { closePool } from './db';
import { startScheduler, stopScheduler } from './jobs';

const server = app.listen(config.port, () => {
  logger.info(`AgentWire running on port ${config.port} [${config.nodeEnv}]`);
  logger.info(`Health check: ${config.baseUrl}/health`);
  if (!config.isTest) startScheduler();
});

// ── Graceful shutdown ──
function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down...`);
  server.close(async () => {
    try {
      stopScheduler();
      await closePool();
      logger.info('Server closed');
      process.exit(0);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.error('Error during shutdown', { message: error.message, stack: error.stack });
      process.exit(1);
    }
  });

  // Force exit after 10s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
