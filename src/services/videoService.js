const cache = require('../cache');
const { nowMs, daysAgoMs } = require('../utils/time');

const VIDEO_CATALOG_TTL = 60 * 1000; // 60 seconds (freshness requirement)
const RECENT_COMPLETION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

class VideoService {
  constructor(db) {
    this.db = db;
    this.getVideosStmt = db.prepare(`
      SELECT * FROM videos 
      WHERE tenant_id = ? AND is_active = 1
      ORDER BY created_at DESC
    `);
    this.getEditorialBoostStmt = db.prepare(`
      SELECT boost FROM editorial_rules
      WHERE tenant_id = ? AND video_id = ? 
      AND (expires_at IS NULL OR expires_at > ?)
    `);
    this.getRecentCompletionsStmt = db.prepare(`
      SELECT DISTINCT video_id FROM user_events
      WHERE tenant_id = ? AND user_id = ? 
      AND event_type = 'complete'
      AND created_at > ?
    `);
  }

  getVideosForTenant(tenantId) {
    const cacheKey = `videos:${tenantId}`;
    let videos = cache.get(cacheKey);
    
    if (!videos) {
      const rows = this.getVideosStmt.all(tenantId);
      videos = rows.map(row => ({
        ...row,
        tags: JSON.parse(row.tags),
      }));
      cache.set(cacheKey, videos, VIDEO_CATALOG_TTL);
    }
    
    return videos;
  }

  getEditorialBoost(tenantId, videoId) {
    const now = nowMs();
    const result = this.getEditorialBoostStmt.get(tenantId, videoId, now);
    return result ? result.boost : 0;
  }

  getRecentCompletions(tenantId, userId) {
    if (!userId) {
      return new Set();
    }
    
    const cutoff = nowMs() - RECENT_COMPLETION_WINDOW_MS;
    const rows = this.getRecentCompletionsStmt.all(tenantId, userId, cutoff);
    return new Set(rows.map(r => r.video_id));
  }

  computeRecencyScore(createdAt, now = nowMs()) {
    // Score decays over time
    // New content (last hour): 1.0
    // 1 day old: ~0.8
    // 7 days old: ~0.3
    // 30 days old: ~0.1
    
    const ageMs = now - createdAt;
    const ageDays = ageMs / (24 * 60 * 60 * 1000);
    
    if (ageDays < 0.04) return 1.0; // < 1 hour
    if (ageDays < 1) return 0.8;
    if (ageDays < 7) return 0.5 + (0.3 * (7 - ageDays) / 6);
    if (ageDays < 30) return 0.2 + (0.1 * (30 - ageDays) / 23);
    return 0.1;
  }
}

module.exports = VideoService;

