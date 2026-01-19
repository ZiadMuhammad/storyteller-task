require('dotenv').config();

module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),
  personalizationEnabled: process.env.PERSONALIZATION_ENABLED === 'true',
  adminToken: process.env.ADMIN_TOKEN || 'dev-admin-token',
  dbPath: process.env.DB_PATH || './data/feed.db',
  nodeEnv: process.env.NODE_ENV || 'development',
};

