const express = require('express');
const { initDatabase } = require('./db/init');
const config = require('./config');
const logger = require('./utils/logger');
const { requestIdMiddleware } = require('./utils/requestId');

// Services
const TenantService = require('./services/tenantService');
const VideoService = require('./services/videoService');
const AffinityService = require('./services/affinityService');
const FeedService = require('./services/feedService');

// Routes
const createFeedRoutes = require('./routes/feedRoutes');
const createAdminRoutes = require('./routes/adminRoutes');
const metricsRoutes = require('./routes/metricsRoutes');

function createApp() {
  const app = express();

  // Initialize database
  const db = initDatabase(config.dbPath);

  // Initialize services
  const tenantService = new TenantService(db);
  const videoService = new VideoService(db);
  const affinityService = new AffinityService(db);
  const feedService = new FeedService(tenantService, videoService, affinityService);

  // Middleware
  app.use(express.json());
  app.use(requestIdMiddleware);

  // Request logging middleware
  app.use((req, res, next) => {
    metricsRoutes.recordRequest();
    const startTime = Date.now();
    
    res.on('finish', () => {
      const duration = Date.now() - startTime;
      logger.info('HTTP request', {
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: duration,
      });
    });
    
    next();
  });

  // Health check (register before other routes)
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });
  });

  // Create routes
  const feedRouter = createFeedRoutes(feedService, tenantService, config);
  const adminRouter = createAdminRoutes(feedRouter);

  // Register routes (metrics before admin to avoid auth middleware)
  app.use('/', feedRouter);
  app.use('/', metricsRoutes.router);
  app.use('/', adminRouter);

  // Error handler
  app.use((err, req, res, next) => {
    metricsRoutes.recordError();
    logger.error('Unhandled error', {
      requestId: req.requestId,
      error: err.message,
      stack: err.stack,
    });

    res.status(500).json({
      error: 'Internal server error',
      requestId: req.requestId,
    });
  });

  // Store db reference for cleanup
  app.locals.db = db;

  return app;
}

module.exports = createApp;

