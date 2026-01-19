const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');

function initDatabase(dbPath) {
  // Ensure data directory exists
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  // Create tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS tenants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      personalization_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS tenant_weights (
      tenant_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value REAL NOT NULL,
      PRIMARY KEY (tenant_id, key),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      tags TEXT NOT NULL,
      maturity_rating TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS editorial_rules (
      tenant_id TEXT NOT NULL,
      video_id TEXT NOT NULL,
      boost REAL NOT NULL,
      expires_at INTEGER,
      PRIMARY KEY (tenant_id, video_id),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (video_id) REFERENCES videos(id)
    );

    CREATE TABLE IF NOT EXISTS user_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      video_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      watch_ms INTEGER,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (tenant_id) REFERENCES tenants(id),
      FOREIGN KEY (video_id) REFERENCES videos(id)
    );

    CREATE INDEX IF NOT EXISTS idx_user_events_tenant_user ON user_events(tenant_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_user_events_created_at ON user_events(created_at);
    CREATE INDEX IF NOT EXISTS idx_videos_tenant_active ON videos(tenant_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_editorial_rules_tenant ON editorial_rules(tenant_id);

    CREATE TABLE IF NOT EXISTS user_tag_affinity (
      tenant_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      tag TEXT NOT NULL,
      score REAL NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (tenant_id, user_id, tag),
      FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    );

    CREATE INDEX IF NOT EXISTS idx_user_tag_affinity_tenant_user ON user_tag_affinity(tenant_id, user_id);
  `);

  logger.info('Database initialized', { dbPath });
  return db;
}

module.exports = { initDatabase };

