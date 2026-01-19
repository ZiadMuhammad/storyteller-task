const express = require('express');
const router = express.Router();

// Simple in-memory metrics
const metrics = {
  requests_total: 0,
  feed_requests_total: 0,
  feed_personalized_total: 0,
  feed_fallback_total: 0,
  feed_durations: [], // Store last 100 durations for percentile calculation
  errors_total: 0,
};

const MAX_DURATIONS = 100;

function recordRequest() {
  metrics.requests_total++;
}

function recordFeedRequest(personalized, durationMs) {
  metrics.feed_requests_total++;
  if (personalized) {
    metrics.feed_personalized_total++;
  } else {
    metrics.feed_fallback_total++;
  }
  
  // Store duration
  metrics.feed_durations.push(durationMs);
  if (metrics.feed_durations.length > MAX_DURATIONS) {
    metrics.feed_durations.shift();
  }
}

function recordError() {
  metrics.errors_total++;
}

function calculatePercentile(values, percentile) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.ceil((percentile / 100) * sorted.length) - 1;
  return sorted[Math.max(0, index)];
}

router.get('/metrics', (req, res) => {
  const durations = metrics.feed_durations;
  const p50 = durations.length > 0 ? calculatePercentile(durations, 50) : 0;
  const p95 = durations.length > 0 ? calculatePercentile(durations, 95) : 0;
  const p99 = durations.length > 0 ? calculatePercentile(durations, 99) : 0;

  res.json({
    requests_total: metrics.requests_total,
    feed_requests_total: metrics.feed_requests_total,
    feed_personalized_total: metrics.feed_personalized_total,
    feed_fallback_total: metrics.feed_fallback_total,
    errors_total: metrics.errors_total,
    feed_durations: {
      count: durations.length,
      p50,
      p95,
      p99,
      min: durations.length > 0 ? Math.min(...durations) : 0,
      max: durations.length > 0 ? Math.max(...durations) : 0,
      avg: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
    },
  });
});

module.exports = {
  router,
  recordRequest,
  recordFeedRequest,
  recordError,
};

