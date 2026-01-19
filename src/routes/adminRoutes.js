const express = require('express');
const router = express.Router();
const logger = require('../utils/logger');
const config = require('../config');

function createAdminRoutes(feedRouter) {
  // Simple token-based auth middleware
  function authMiddleware(req, res, next) {
    const token = req.headers['authorization']?.replace('Bearer ', '') || 
                  req.query.token;
    
    if (token !== config.adminToken) {
      logger.warn('Unauthorized admin access attempt', {
        requestId: req.requestId,
        ip: req.ip,
      });
      return res.status(401).json({
        error: 'Unauthorized',
        requestId: req.requestId,
      });
    }
    
    next();
  }

  router.use(authMiddleware);

  router.post('/admin/kill-switch', (req, res) => {
    const { enabled } = req.body;
    
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({
        error: 'Invalid request body. Expected: { "enabled": boolean }',
        requestId: req.requestId,
      });
    }

    feedRouter.setKillSwitchState(enabled);
    
    res.json({
      success: true,
      enabled: feedRouter.getKillSwitchState(),
      message: `Personalization kill switch ${enabled ? 'enabled' : 'disabled'}`,
      requestId: req.requestId,
    });
  });

  router.get('/admin/kill-switch', (req, res) => {
    res.json({
      enabled: feedRouter.getKillSwitchState(),
      globalConfig: config.personalizationEnabled,
      requestId: req.requestId,
    });
  });

  router.get('/admin/cache/stats', (req, res) => {
    const cache = require('../cache');
    res.json({
      size: cache.size(),
      requestId: req.requestId,
    });
  });

  router.post('/admin/cache/clear', (req, res) => {
    const cache = require('../cache');
    cache.clear();
    logger.info('Cache cleared via admin endpoint', { requestId: req.requestId });
    res.json({
      success: true,
      message: 'Cache cleared',
      requestId: req.requestId,
    });
  });

  return router;
}

module.exports = createAdminRoutes;

