const cache = require('../cache');
const logger = require('../utils/logger');

const TENANT_WEIGHTS_TTL = 5 * 60 * 1000; // 5 minutes

class TenantService {
  constructor(db) {
    this.db = db;
    this.getTenantStmt = db.prepare('SELECT * FROM tenants WHERE id = ?');
    this.getWeightsStmt = db.prepare('SELECT key, value FROM tenant_weights WHERE tenant_id = ?');
  }

  getTenant(tenantId) {
    const cacheKey = `tenant:${tenantId}`;
    let tenant = cache.get(cacheKey);
    
    if (!tenant) {
      tenant = this.getTenantStmt.get(tenantId);
      if (tenant) {
        cache.set(cacheKey, tenant, TENANT_WEIGHTS_TTL);
      }
    }
    
    return tenant;
  }

  getWeights(tenantId) {
    const cacheKey = `weights:${tenantId}`;
    let weights = cache.get(cacheKey);
    
    if (!weights) {
      const rows = this.getWeightsStmt.all(tenantId);
      weights = {};
      for (const row of rows) {
        weights[row.key] = row.value;
      }
      
      // Set defaults if missing
      if (!weights.tag_affinity_weight) weights.tag_affinity_weight = 2.0;
      if (!weights.recency_weight) weights.recency_weight = 2.0;
      if (!weights.editorial_boost_weight) weights.editorial_boost_weight = 1.5;
      if (!weights.completion_weight) weights.completion_weight = 2.0;
      
      cache.set(cacheKey, weights, TENANT_WEIGHTS_TTL);
    }
    
    return weights;
  }

  isPersonalizationEnabled(tenantId, globalEnabled) {
    if (!globalEnabled) {
      return false;
    }
    
    const tenant = this.getTenant(tenantId);
    if (!tenant) {
      return false;
    }
    
    return tenant.personalization_enabled === 1;
  }
}

module.exports = TenantService;

