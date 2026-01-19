# Storyteller Feed Backend - Personalized Video Feed API

A working prototype backend for a TikTok-style SDK that serves personalized vertical video feeds with multi-tenant support, feature flags, and in-memory caching.

Instead of redis I used in-memory cache, and instead of postgresql I used sqlite to demonstrate my design.

## Requirements

- **Node.js**: >= 18.0.0
- **npm** or **yarn**

## Installation

1. Clone the repository and navigate to the project directory:
```bash
cd storyteller-task
```

2. Install dependencies:
```bash
npm install
```

3. Create a `.env` file (optional, defaults are provided):

Create `.env` file with the following variables (or skip to use defaults):
```
PORT=3000
PERSONALIZATION_ENABLED=true
ADMIN_TOKEN=dev-admin-token-change-in-production
DB_PATH=./data/feed.db
NODE_ENV=development
```

## Setup & Running

1. **Seed the database** (creates tables and sample data):
```bash
npm run seed
```

This creates:
- 2 tenants (tenantA, tenantB) with different ranking weights
- 50+ videos with various tags and timestamps
- Editorial boosts for selected videos
- User events for 3 test users (hashed123, hashed456, hashed789)

2. **Start the server**:
```bash
npm start
```

Or for development with auto-reload:
```bash
npm run dev
```

The server will start on `http://localhost:3000` (or the port specified in `.env`).

## API Endpoints

### GET /v1/feed

Fetch a personalized video feed.

**Headers:**
- `X-Tenant-Id` (required): Tenant identifier
- `X-User-Id` (optional): Hashed user ID for personalization

**Query Parameters:**
- `limit` (optional): Number of items to return (default: 20, max: 50)

**Response:**
```json
{
  "tenantId": "tenantA",
  "userId": "hashed123",
  "personalized": true,
  "items": [
    {
      "videoId": "v_tenantA_001",
      "title": "Video 1 - fitness, mma",
      "tags": ["fitness", "mma"],
      "maturityRating": "PG13",
      "score": 12.34,
      "reason": ["tag_affinity:fitness", "+editorial_boost:5.0", "+recent"]
    }
  ],
  "generatedAt": "2024-01-15T10:30:00.000Z"
}
```

**Example Requests:**

```bash
# Anonymous user (no personalization)
curl -H "X-Tenant-Id: tenantA" http://localhost:3000/v1/feed

# Personalized feed for user
curl -H "X-Tenant-Id: tenantA" -H "X-User-Id: hashed123" http://localhost:3000/v1/feed

# Custom limit
curl -H "X-Tenant-Id: tenantA" -H "X-User-Id: hashed123" "http://localhost:3000/v1/feed?limit=10"

# Different tenant
curl -H "X-Tenant-Id: tenantB" -H "X-User-Id: hashed789" http://localhost:3000/v1/feed
```

### GET /health

Health check endpoint.

```bash
curl http://localhost:3000/health
```

### GET /metrics

Get service metrics (request counts, durations, percentiles).

```bash
curl http://localhost:3000/metrics
```

Response:
```json
{
  "requests_total": 150,
  "feed_requests_total": 100,
  "feed_personalized_total": 75,
  "feed_fallback_total": 25,
  "errors_total": 2,
  "feed_durations": {
    "count": 100,
    "p50": 45,
    "p95": 120,
    "p99": 200,
    "min": 10,
    "max": 250,
    "avg": 55.5
  }
}
```

### POST /admin/kill-switch

Toggle personalization kill switch (requires admin token).

**Headers:**
- `Authorization: Bearer <ADMIN_TOKEN>` or `?token=<ADMIN_TOKEN>`

**Body:**
```json
{
  "enabled": false
}
```

**Examples:**
```bash
# Disable personalization
curl -X POST http://localhost:3000/admin/kill-switch \
  -H "Authorization: Bearer dev-admin-token-change-in-production" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'

# Check current state
curl -H "Authorization: Bearer dev-admin-token-change-in-production" \
  http://localhost:3000/admin/kill-switch
```

### GET /admin/cache/stats

Get cache statistics (admin only).

```bash
curl -H "Authorization: Bearer dev-admin-token-change-in-production" \
  http://localhost:3000/admin/cache/stats
```

### POST /admin/cache/clear

Clear the in-memory cache (admin only).

```bash
curl -X POST -H "Authorization: Bearer dev-admin-token-change-in-production" \
  http://localhost:3000/admin/cache/clear
```

## Personalization Logic

The feed uses a heuristic scoring system with the following components:

### Scoring Formula

```
score = 
  w_tag * tag_affinity_score +
  w_recency * recency_score +
  w_editorial * editorial_boost +
  w_completion * completion_bonus
```

### Components

1. **Tag Affinity** (`tag_affinity_weight`): Based on user's historical engagement with videos containing similar tags
   - Computed from user events (completions, watches, likes)
   - Higher weight for completions, moderate for long watches (>30s), lower for clicks

2. **Recency** (`recency_weight`): Favors newer content
   - Decay function: <1 hour = 1.0, 1 day = 0.8, 7 days = 0.3, 30+ days = 0.1

3. **Editorial Boost** (`editorial_boost_weight`): Manual boosts from CMS
   - Applied to specific videos per tenant
   - Can have expiration dates

4. **Completion Bonus** (`completion_weight`): Bonus for videos with tags the user has completed before

### Cold Start

- If no `X-User-Id` header or no user affinities exist, falls back to:
  - Recency + Editorial boosts only
  - `personalized: false` in response

### Exclusions

- Videos completed by the user in the last 7 days are excluded from the feed

## Caching Strategy

In-memory cache with TTLs:

- **Tenant weights**: 5 minutes
- **Video catalog**: 60 seconds (freshness requirement)
- **User tag affinities**: 5 minutes
- **Feed responses**: 20 seconds (keyed by tenantId, userId, limit, personalized flag)

Cache can be disabled or cleared via admin endpoints.

## Feature Flags & Kill Switch

Personalization can be controlled at multiple levels:

1. **Global environment variable**: `PERSONALIZATION_ENABLED=true/false`
2. **Per-tenant**: `tenants.personalization_enabled` column in database
3. **Runtime kill switch**: `/admin/kill-switch` endpoint (in-memory, resets on restart)

If any level disables personalization, the feed returns non-personalized results.

## Database Schema

The SQLite database includes:

- `tenants`: Tenant configuration
- `tenant_weights`: Customizable ranking weights per tenant
- `videos`: Video catalog with tags and metadata
- `editorial_rules`: Manual boosts for videos
- `user_events`: User engagement events (impressions, clicks, watches, completions, likes, skips)
- `user_tag_affinity`: Pre-computed tag affinity scores (optional, can be computed on-the-fly)

## Project Structure

```
/
├── src/
│   ├── config/          # Configuration and env parsing
│   ├── db/              # Database init, migrations, seed
│   ├── cache/           # In-memory TTL cache
│   ├── services/        # Business logic
│   │   ├── feedService.js
│   │   ├── affinityService.js
│   │   ├── tenantService.js
│   │   └── videoService.js
│   ├── routes/          # Express route handlers
│   │   ├── feedRoutes.js
│   │   ├── adminRoutes.js
│   │   └── metricsRoutes.js
│   └── utils/           # Logger, requestId, time helpers
│   └── app.js           # Express app setup
├── server.js            # Server entry point
└── README.md
```

## Observability

- **Structured logging**: JSON logs with requestId, timestamps, and context
- **Metrics endpoint**: Request counts, feed statistics, duration percentiles (p50, p95, p99)
- **Request tracking**: Every request gets a UUID requestId in headers

## Testing Different Scenarios

### 1. Compare personalized vs non-personalized

```bash
# Personalized (user has watched fitness videos)
curl -H "X-Tenant-Id: tenantA" -H "X-User-Id: hashed123" http://localhost:3000/v1/feed

# Non-personalized (anonymous)
curl -H "X-Tenant-Id: tenantA" http://localhost:3000/v1/feed
```

### 2. Different tenants with different weights

```bash
# Tenant A (higher tag affinity weight)
curl -H "X-Tenant-Id: tenantA" -H "X-User-Id: hashed123" http://localhost:3000/v1/feed

# Tenant B (higher recency weight)
curl -H "X-Tenant-Id: tenantB" -H "X-User-Id: hashed789" http://localhost:3000/v1/feed
```

### 3. Test kill switch

```bash
# Disable personalization
curl -X POST http://localhost:3000/admin/kill-switch \
  -H "Authorization: Bearer dev-admin-token-change-in-production" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'

# Now all feeds are non-personalized
curl -H "X-Tenant-Id: tenantA" -H "X-User-Id: hashed123" http://localhost:3000/v1/feed
```

## Notes

- This is a **prototype**, not production-ready code
- Database is file-based SQLite (stored in `./data/feed.db`)
- Cache is in-memory (cleared on restart)
- Kill switch state is in-memory (resets on restart)
- User events are stored but not automatically cleaned up (90-day retention can be added)
- No authentication/authorization beyond admin token for admin endpoints

## Troubleshooting

- **Database errors**: Ensure the `data/` directory is writable
- **Port already in use**: Change `PORT` in `.env`
- **No videos returned**: Run `npm run seed` to populate data
- **Cache not clearing**: Use `/admin/cache/clear` endpoint

