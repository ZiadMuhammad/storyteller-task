const { initDatabase } = require('./init');
const config = require('../config');
const { nowMs, daysAgoMs, minutesAgoMs } = require('../utils/time');
const logger = require('../utils/logger');

function seedDatabase() {
  const db = initDatabase(config.dbPath);

  // Clear existing data (for re-seeding)
  db.exec(`
    DELETE FROM user_tag_affinity;
    DELETE FROM user_events;
    DELETE FROM editorial_rules;
    DELETE FROM videos;
    DELETE FROM tenant_weights;
    DELETE FROM tenants;
  `);

  const now = nowMs();
  const oneDayAgo = daysAgoMs(1);
  const twoDaysAgo = daysAgoMs(2);
  const oneWeekAgo = daysAgoMs(7);
  const twoWeeksAgo = daysAgoMs(14);

  // Insert tenants
  const insertTenant = db.prepare('INSERT INTO tenants (id, name, personalization_enabled) VALUES (?, ?, ?)');
  insertTenant.run('tenantA', 'Tenant A', 1);
  insertTenant.run('tenantB', 'Tenant B', 1);

  // Insert tenant weights
  const insertWeight = db.prepare('INSERT INTO tenant_weights (tenant_id, key, value) VALUES (?, ?, ?)');
  
  // Tenant A weights
  insertWeight.run('tenantA', 'tag_affinity_weight', 3.0);
  insertWeight.run('tenantA', 'recency_weight', 2.0);
  insertWeight.run('tenantA', 'editorial_boost_weight', 1.5);
  insertWeight.run('tenantA', 'completion_weight', 2.5);

  // Tenant B weights (different emphasis)
  insertWeight.run('tenantB', 'tag_affinity_weight', 2.0);
  insertWeight.run('tenantB', 'recency_weight', 3.0);
  insertWeight.run('tenantB', 'editorial_boost_weight', 2.0);
  insertWeight.run('tenantB', 'completion_weight', 1.5);

  // Insert videos
  const insertVideo = db.prepare(`
    INSERT INTO videos (id, tenant_id, title, tags, maturity_rating, created_at, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const tags = [
    ['fitness', 'mma'],
    ['fitness', 'boxing'],
    ['fitness', 'yoga'],
    ['comedy', 'skit'],
    ['comedy', 'prank'],
    ['music', 'hiphop'],
    ['music', 'pop'],
    ['cooking', 'italian'],
    ['cooking', 'asian'],
    ['travel', 'europe'],
    ['travel', 'asia'],
    ['tech', 'gadgets'],
    ['tech', 'coding'],
    ['gaming', 'fps'],
    ['gaming', 'rpg'],
  ];

  const maturityRatings = ['G', 'PG', 'PG13', 'R'];

  // Create 50+ videos for tenantA
  for (let i = 1; i <= 30; i++) {
    const videoTags = tags[i % tags.length];
    const createdAt = i <= 10 ? now - (i * 60000) : // Recent videos (last 10 minutes)
                      i <= 20 ? oneDayAgo - (i * 60000) :
                      i <= 30 ? twoDaysAgo - (i * 60000) : twoWeeksAgo;
    
    insertVideo.run(
      `v_tenantA_${String(i).padStart(3, '0')}`,
      'tenantA',
      `Video ${i} - ${videoTags.join(', ')}`,
      JSON.stringify(videoTags),
      maturityRatings[i % maturityRatings.length],
      createdAt,
      1
    );
  }

  // Create videos for tenantB
  for (let i = 1; i <= 25; i++) {
    const videoTags = tags[(i + 5) % tags.length];
    const createdAt = i <= 8 ? now - (i * 60000) :
                      i <= 15 ? oneDayAgo - (i * 60000) :
                      twoDaysAgo - (i * 60000);
    
    insertVideo.run(
      `v_tenantB_${String(i).padStart(3, '0')}`,
      'tenantB',
      `Video ${i} - ${videoTags.join(', ')}`,
      JSON.stringify(videoTags),
      maturityRatings[i % maturityRatings.length],
      createdAt,
      1
    );
  }

  // Insert editorial rules
  const insertEditorial = db.prepare(`
    INSERT INTO editorial_rules (tenant_id, video_id, boost, expires_at)
    VALUES (?, ?, ?, ?)
  `);

  // Boost some videos for tenantA
  insertEditorial.run('tenantA', 'v_tenantA_001', 5.0, null);
  insertEditorial.run('tenantA', 'v_tenantA_005', 3.0, now + 7 * 24 * 60 * 60 * 1000); // Expires in 7 days
  insertEditorial.run('tenantA', 'v_tenantA_010', 2.5, null);

  // Boost some videos for tenantB
  insertEditorial.run('tenantB', 'v_tenantB_001', 4.0, null);
  insertEditorial.run('tenantB', 'v_tenantB_008', 3.5, null);

  // Insert user events
  const insertEvent = db.prepare(`
    INSERT INTO user_events (tenant_id, user_id, video_id, event_type, watch_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  // User hashed123 events for tenantA
  const user1Events = [
    { videoId: 'v_tenantA_001', type: 'complete', watchMs: 45000, createdAt: oneDayAgo },
    { videoId: 'v_tenantA_001', type: 'like', watchMs: null, createdAt: oneDayAgo + 1000 },
    { videoId: 'v_tenantA_003', type: 'watch', watchMs: 30000, createdAt: oneDayAgo + 2000 },
    { videoId: 'v_tenantA_005', type: 'complete', watchMs: 60000, createdAt: twoDaysAgo },
    { videoId: 'v_tenantA_007', type: 'watch', watchMs: 20000, createdAt: twoDaysAgo + 1000 },
    { videoId: 'v_tenantA_012', type: 'complete', watchMs: 50000, createdAt: oneWeekAgo },
  ];

  for (const event of user1Events) {
    insertEvent.run('tenantA', 'hashed123', event.videoId, event.type, event.watchMs, event.createdAt);
  }

  // User hashed456 events for tenantA
  const user2Events = [
    { videoId: 'v_tenantA_002', type: 'complete', watchMs: 55000, createdAt: oneDayAgo },
    { videoId: 'v_tenantA_004', type: 'complete', watchMs: 48000, createdAt: oneDayAgo + 1000 },
    { videoId: 'v_tenantA_006', type: 'watch', watchMs: 25000, createdAt: twoDaysAgo },
    { videoId: 'v_tenantA_008', type: 'like', watchMs: null, createdAt: twoDaysAgo + 1000 },
  ];

  for (const event of user2Events) {
    insertEvent.run('tenantA', 'hashed456', event.videoId, event.type, event.watchMs, event.createdAt);
  }

  // User hashed789 events for tenantB
  const user3Events = [
    { videoId: 'v_tenantB_001', type: 'complete', watchMs: 50000, createdAt: oneDayAgo },
    { videoId: 'v_tenantB_003', type: 'watch', watchMs: 30000, createdAt: oneDayAgo + 1000 },
    { videoId: 'v_tenantB_005', type: 'complete', watchMs: 60000, createdAt: twoDaysAgo },
  ];

  for (const event of user3Events) {
    insertEvent.run('tenantB', 'hashed789', event.videoId, event.type, event.watchMs, event.createdAt);
  }

  // Compute and insert user tag affinities
  const computeAffinities = db.prepare(`
    SELECT 
      user_events.tenant_id,
      user_events.user_id,
      json_each.value as tag,
      SUM(
        CASE 
          WHEN user_events.event_type = 'complete' THEN 3.0
          WHEN user_events.event_type = 'watch' AND user_events.watch_ms > 30000 THEN 2.0
          WHEN user_events.event_type = 'watch' THEN 1.0
          WHEN user_events.event_type = 'like' THEN 1.5
          ELSE 0.5
        END
      ) as score
    FROM user_events
    JOIN videos ON user_events.video_id = videos.id
    JOIN json_each(videos.tags)
    WHERE user_events.created_at > ?
    GROUP BY user_events.tenant_id, user_events.user_id, tag
  `);

  const insertAffinity = db.prepare(`
    INSERT OR REPLACE INTO user_tag_affinity (tenant_id, user_id, tag, score, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const ninetyDaysAgo = daysAgoMs(90);
  const affinities = computeAffinities.all(ninetyDaysAgo);

  for (const aff of affinities) {
    insertAffinity.run(
      aff.tenant_id,
      aff.user_id,
      aff.tag,
      aff.score,
      now
    );
  }

  db.close();
  logger.info('Database seeded successfully');
}

if (require.main === module) {
  seedDatabase();
}

module.exports = { seedDatabase };

