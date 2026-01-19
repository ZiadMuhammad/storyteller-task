const express = require('express');
const router = express.Router();
const logger = require('../utils/logger');
const cache = require('../cache');
const { nowMs } = require('../utils/time');
const metricsRoutes = require('./metricsRoutes');

const FEED_CACHE_TTL = 20 * 1000; // 20 seconds

function createFeedRoutes(feedService, tenantService, config) {
  // In-memory kill switch (resets on restart)
  let killSwitchEnabled = config.personalizationEnabled;

  router.get('/v1/feed', (req, res) => {
    const requestId = req.requestId;
    const startTime = nowMs();

    try {
      // Validate tenant ID
      const tenantId = req.headers['x-tenant-id'];
      if (!tenantId) {
        logger.warn('Missing X-Tenant-Id header', { requestId });
        return res.status(400).json({
          error: 'Missing required header: X-Tenant-Id',
          requestId,
        });
      }

      // Get user ID (optional)
      const userId = req.headers['x-user-id'] || null;

      // Get limit
      let limit = parseInt(req.query.limit || '20', 10);
      if (isNaN(limit) || limit < 1) limit = 20;
      if (limit > 50) limit = 50;

      // Check if tenant exists
      const tenant = tenantService.getTenant(tenantId);
      if (!tenant) {
        logger.warn('Tenant not found', { requestId, tenantId });
        return res.status(404).json({
          error: 'Tenant not found',
          requestId,
        });
      }

      // Determine if personalization should be enabled
      const globalEnabled = killSwitchEnabled && config.personalizationEnabled;
      const personalized = tenantService.isPersonalizationEnabled(tenantId, globalEnabled);

      // Check cache
      const cacheKey = `feed:${tenantId}:${userId || 'anon'}:${limit}:${personalized}`;
      const cached = cache.get(cacheKey);
      
      if (cached) {
        const duration = nowMs() - startTime;
        metricsRoutes.recordFeedRequest(personalized, duration);
        logger.debug('Feed served from cache', {
          requestId,
          tenantId,
          userId: userId || 'anonymous',
          durationMs: duration,
        });
        return res.json(cached);
      }

      // Generate feed
      const feed = feedService.generateFeed(tenantId, userId, limit, personalized, requestId);

      // Cache the result
      cache.set(cacheKey, feed, FEED_CACHE_TTL);

      const duration = nowMs() - startTime;
      
      // Record metrics
      metricsRoutes.recordFeedRequest(personalized, duration);
      
      logger.info('Feed request completed', {
        requestId,
        tenantId,
        userId: userId || 'anonymous',
        personalized,
        itemCount: feed.items.length,
        durationMs: duration,
      });

      res.json(feed);
    } catch (error) {
      metricsRoutes.recordError();
      logger.error('Feed request failed', {
        requestId: req.requestId,
        error: error.message,
        stack: error.stack,
      });

      res.status(500).json({
        error: 'Internal server error',
        requestId: req.requestId,
      });
    }
  });

  // Expose kill switch state getter/setter for admin routes
  router.getKillSwitchState = () => killSwitchEnabled;
  router.setKillSwitchState = (enabled) => {
    killSwitchEnabled = enabled;
    logger.info('Kill switch toggled', { enabled: killSwitchEnabled });
  };

  return router;
}

module.exports = createFeedRoutes;

