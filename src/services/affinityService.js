const cache = require('../cache');
const { nowMs, daysAgoMs } = require('../utils/time');

const AFFINITY_TTL = 5 * 60 * 1000; // 5 minutes

class AffinityService {
  constructor(db) {
    this.db = db;
    this.getAffinitiesStmt = db.prepare(`
      SELECT tag, score FROM user_tag_affinity
      WHERE tenant_id = ? AND user_id = ?
    `);
    
    // Compute affinities on the fly if not in cache
    this.computeAffinitiesStmt = db.prepare(`
      SELECT 
        json_each.value as tag,
        SUM(
          CASE 
            WHEN event_type = 'complete' THEN 3.0
            WHEN event_type = 'watch' AND watch_ms > 30000 THEN 2.0
            WHEN event_type = 'watch' THEN 1.0
            WHEN event_type = 'like' THEN 1.5
            WHEN event_type = 'click' THEN 0.8
            ELSE 0.5
          END
        ) as score
      FROM user_events
      JOIN videos ON user_events.video_id = videos.id
      JOIN json_each(videos.tags)
      WHERE user_events.tenant_id = ? 
        AND user_events.user_id = ?
        AND user_events.created_at > ?
      GROUP BY tag
    `);
  }

  getUserTagAffinities(tenantId, userId) {
    if (!userId) {
      return {};
    }

    const cacheKey = `affinities:${tenantId}:${userId}`;
    let affinities = cache.get(cacheKey);
    
    if (!affinities) {
      // Try to get from pre-computed table first
      const rows = this.getAffinitiesStmt.all(tenantId, userId);
      
      if (rows.length > 0) {
        affinities = {};
        for (const row of rows) {
          affinities[row.tag] = row.score;
        }
      } else {
        // Compute on the fly from events (last 90 days)
        const ninetyDaysAgo = daysAgoMs(90);
        const computed = this.computeAffinitiesStmt.all(tenantId, userId, ninetyDaysAgo);
        affinities = {};
        for (const row of computed) {
          affinities[row.tag] = row.score;
        }
      }
      
      cache.set(cacheKey, affinities, AFFINITY_TTL);
    }
    
    return affinities;
  }

  getTagAffinityScore(affinities, videoTags) {
    if (!videoTags || videoTags.length === 0) {
      return 0;
    }
    
    let totalScore = 0;
    for (const tag of videoTags) {
      totalScore += affinities[tag] || 0;
    }
    
    // Average or sum? Using sum for now, can normalize if needed
    return totalScore;
  }
}

module.exports = AffinityService;

