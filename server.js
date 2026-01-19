const createApp = require('./src/app');
const config = require('./src/config');
const logger = require('./src/utils/logger');

const app = createApp();
const server = app.listen(config.port, () => {
  logger.info('Server started', {
    port: config.port,
    nodeEnv: config.nodeEnv,
    personalizationEnabled: config.personalizationEnabled,
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  server.close(() => {
    if (app.locals.db) {
      app.locals.db.close();
    }
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  server.close(() => {
    if (app.locals.db) {
      app.locals.db.close();
    }
    process.exit(0);
  });
});

