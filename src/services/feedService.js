const logger = require('../utils/logger');
const { nowMs, unixMsToISO } = require('../utils/time');

class FeedService {
  constructor(tenantService, videoService, affinityService) {
    this.tenantService = tenantService;
    this.videoService = videoService;
    this.affinityService = affinityService;
  }

  generateFeed(tenantId, userId, limit, personalized, requestId) {
    const startTime = nowMs();
    
    try {
      // Get tenant weights
      const weights = this.tenantService.getWeights(tenantId);
      
      // Get all active videos for tenant
      const allVideos = this.videoService.getVideosForTenant(tenantId);
      
      if (allVideos.length === 0) {
        return {
          tenantId,
          userId: userId || null,
          personalized: false,
          items: [],
          generatedAt: unixMsToISO(nowMs()),
        };
      }

      // Get user affinities if personalized
      let affinities = {};
      let recentCompletions = new Set();
      
      if (personalized && userId) {
        affinities = this.affinityService.getUserTagAffinities(tenantId, userId);
        recentCompletions = this.videoService.getRecentCompletions(tenantId, userId);
      }

      // Score and rank videos
      const scoredVideos = allVideos
        .map(video => {
          // Skip recently completed videos
          if (recentCompletions.has(video.id)) {
            return null;
          }

          const reasons = [];
          let score = 0;

          if (personalized && userId && Object.keys(affinities).length > 0) {
            // Tag affinity score
            const tagAffinityScore = this.affinityService.getTagAffinityScore(
              affinities,
              video.tags
            );
            if (tagAffinityScore > 0) {
              const weighted = tagAffinityScore * weights.tag_affinity_weight;
              score += weighted;
              reasons.push(`tag_affinity:${video.tags.filter(t => affinities[t]).join(',')}`);
            }
          }

          // Recency score (always applied)
          const recencyScore = this.videoService.computeRecencyScore(video.created_at);
          const recencyWeighted = recencyScore * weights.recency_weight;
          score += recencyWeighted;
          if (recencyScore > 0.7) {
            reasons.push('+recent');
          }

          // Editorial boost
          const editorialBoost = this.videoService.getEditorialBoost(tenantId, video.id);
          if (editorialBoost > 0) {
            const boostWeighted = editorialBoost * weights.editorial_boost_weight;
            score += boostWeighted;
            reasons.push(`+editorial_boost:${editorialBoost.toFixed(1)}`);
          }

          // Completion bonus (if user completed similar tags)
          if (personalized && userId && Object.keys(affinities).length > 0) {
            const hasSimilarTags = video.tags.some(tag => affinities[tag] && affinities[tag] > 2);
            if (hasSimilarTags) {
              const completionBonus = weights.completion_weight * 0.5;
              score += completionBonus;
              reasons.push('+completion_bonus');
            }
          }

          // Cold start fallback: if no personalization signals, emphasize recency + editorial
          if (!personalized || !userId || Object.keys(affinities).length === 0) {
            if (reasons.length === 0) {
              reasons.push('trending');
            }
          }

          return {
            videoId: video.id,
            title: video.title,
            tags: video.tags,
            maturityRating: video.maturity_rating,
            score: Math.round(score * 100) / 100, // Round to 2 decimals
            reason: reasons.length > 0 ? reasons : ['default'],
          };
        })
        .filter(v => v !== null) // Remove nulls (recently completed)
        .sort((a, b) => b.score - a.score) // Sort by score descending
        .slice(0, limit);

      const duration = nowMs() - startTime;
      logger.info('Feed generated', {
        requestId,
        tenantId,
        userId: userId || 'anonymous',
        personalized,
        videoCount: scoredVideos.length,
        durationMs: duration,
      });

      return {
        tenantId,
        userId: userId || null,
        personalized,
        items: scoredVideos,
        generatedAt: unixMsToISO(nowMs()),
      };
    } catch (error) {
      logger.error('Error generating feed', {
        requestId,
        tenantId,
        userId,
        error: error.message,
        stack: error.stack,
      });
      throw error;
    }
  }
}

module.exports = FeedService;

