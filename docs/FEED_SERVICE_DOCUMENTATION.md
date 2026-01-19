# FeedService Documentation

## Overview

`FeedService` is the **core orchestration service** responsible for generating personalized video feeds. It coordinates data from multiple sources (tenant weights, videos, user affinities) and applies a heuristic scoring algorithm to rank videos for each user.

**File**: `src/services/feedService.js`

---

## Purpose

The `FeedService` takes a tenant ID, user ID, and limit, then:
1. Gathers all necessary data (weights, videos, user preferences)
2. Scores each video using a multi-factor algorithm
3. Ranks videos by score
4. Filters out recently completed videos
5. Returns the top N videos as a personalized feed

---

## Class Structure

```javascript
class FeedService {
  constructor(tenantService, videoService, affinityService)
  generateFeed(tenantId, userId, limit, personalized, requestId)
}
```

### Dependencies

- **tenantService**: Provides tenant configuration and ranking weights
- **videoService**: Provides video catalog, recency scores, editorial boosts
- **affinityService**: Provides user tag preferences and affinity scoring

---

## Main Method: `generateFeed()`

### Signature

```javascript
generateFeed(tenantId, userId, limit, personalized, requestId)
```

### Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `tenantId` | string | Tenant identifier (required) |
| `userId` | string \| null | Hashed user ID (null for anonymous) |
| `limit` | number | Maximum number of videos to return (default: 20) |
| `personalized` | boolean | Whether to apply personalization |
| `requestId` | string | UUID for request tracing |

### Returns

```javascript
{
  tenantId: string,
  userId: string | null,
  personalized: boolean,
  items: Array<VideoItem>,
  generatedAt: string // ISO 8601 timestamp
}
```

### VideoItem Structure

```javascript
{
  videoId: string,
  title: string,
  tags: Array<string>,
  maturityRating: string, // G, PG, PG13, R
  score: number, // Final ranking score (rounded to 2 decimals)
  reason: Array<string> // Explanation of ranking factors
}
```

---

## Step-by-Step Process

### Step 1: Gather Tenant Configuration

```javascript
const weights = this.tenantService.getWeights(tenantId);
```

**What it does:**
- Retrieves tenant-specific ranking weights
- Returns object like: `{ tag_affinity_weight: 3.0, recency_weight: 2.0, ... }`
- Uses default weights if tenant hasn't customized

**Example:**
```javascript
weights = {
  tag_affinity_weight: 3.0,      // How much user preferences matter
  recency_weight: 2.0,            // How much newness matters
  editorial_boost_weight: 1.5,    // How much manual boosts matter
  completion_weight: 2.0          // How much completion history matters
}
```

---

### Step 2: Get Video Catalog

```javascript
const allVideos = this.videoService.getVideosForTenant(tenantId);
```

**What it does:**
- Retrieves all active videos for the tenant
- Cached for 60 seconds (freshness requirement)
- Returns array of video objects with metadata

**Video Object Structure:**
```javascript
{
  id: "v_tenantA_001",
  tenant_id: "tenantA",
  title: "Video 1 - fitness, mma",
  tags: ["fitness", "mma"], // Parsed from JSON
  maturity_rating: "PG13",
  created_at: 1705315200000, // Unix timestamp (ms)
  is_active: 1
}
```

**Edge Case Handling:**
- If no videos exist, returns empty feed immediately

---

### Step 3: Get User Context (if personalized)

```javascript
if (personalized && userId) {
  affinities = this.affinityService.getUserTagAffinities(tenantId, userId);
  recentCompletions = this.videoService.getRecentCompletions(tenantId, userId);
}
```

**What it does:**

**A. Get User Tag Affinities:**
- Retrieves user's preference scores for each tag
- Example: `{ fitness: 7.5, mma: 2.0, comedy: 0.5 }`
- Scores based on user's watch history (last 90 days)
- Cached for 5 minutes

**B. Get Recent Completions:**
- Retrieves videos user completed in last 7 days
- Returns Set of video IDs
- Used to exclude these videos from feed

**Example:**
```javascript
affinities = {
  fitness: 7.5,  // User loves fitness content
  mma: 2.0,      // User likes MMA content
  comedy: 0.5    // User rarely watches comedy
}

recentCompletions = Set(["v_001", "v_005"]) // Exclude these videos
```

---

### Step 4: Score Each Video

For each video in the catalog, the service computes a **multi-factor score**:

#### Scoring Formula

```
total_score = 
  tag_affinity_score × tag_affinity_weight +
  recency_score × recency_weight +
  editorial_boost × editorial_boost_weight +
  completion_bonus × completion_weight
```

#### 4A. Tag Affinity Score (if personalized)

```javascript
if (personalized && userId && Object.keys(affinities).length > 0) {
  const tagAffinityScore = this.affinityService.getTagAffinityScore(
    affinities,
    video.tags
  );
  if (tagAffinityScore > 0) {
    const weighted = tagAffinityScore * weights.tag_affinity_weight;
    score += weighted;
  }
}
```

**What it does:**
- Sums user's affinity scores for each tag in the video
- Example: Video has tags `["fitness", "mma"]`
  - User affinity: `fitness: 7.5, mma: 2.0`
  - Tag affinity score = `7.5 + 2.0 = 9.5`
- Multiplies by `tag_affinity_weight` (e.g., `9.5 × 3.0 = 28.5`)
- Adds to total score

**Reason String**: `"tag_affinity:fitness,mma"`

---

#### 4B. Recency Score (always applied)

```javascript
const recencyScore = this.videoService.computeRecencyScore(video.created_at);
const recencyWeighted = recencyScore * weights.recency_weight;
score += recencyWeighted;
```

**What it does:**
- Computes time-decay score based on video age
- **Decay Function**:
  - <1 hour old: `1.0` (maximum)
  - 1 day old: `0.8`
  - 7 days old: `0.3`
  - 30+ days old: `0.1` (floor)
- Multiplies by `recency_weight` (e.g., `0.8 × 2.0 = 1.6`)
- Always applied (even for anonymous users)

**Reason String**: `"+recent"` (if score > 0.7)

---

#### 4C. Editorial Boost

```javascript
const editorialBoost = this.videoService.getEditorialBoost(tenantId, video.id);
if (editorialBoost > 0) {
  const boostWeighted = editorialBoost * weights.editorial_boost_weight;
  score += boostWeighted;
}
```

**What it does:**
- Checks if video has manual editorial boost (from CMS)
- Example: Video has `boost: 5.0` in `editorial_rules` table
- Multiplies by `editorial_boost_weight` (e.g., `5.0 × 1.5 = 7.5`)
- Adds to total score
- Expired boosts are ignored

**Reason String**: `"+editorial_boost:5.0"`

---

#### 4D. Completion Bonus (if personalized)

```javascript
if (personalized && userId && Object.keys(affinities).length > 0) {
  const hasSimilarTags = video.tags.some(
    tag => affinities[tag] && affinities[tag] > 2
  );
  if (hasSimilarTags) {
    const completionBonus = weights.completion_weight * 0.5;
    score += completionBonus;
  }
}
```

**What it does:**
- Checks if user has completed videos with similar tags
- Condition: User has affinity > 2.0 for at least one tag in video
- Adds bonus: `completion_weight × 0.5` (e.g., `2.0 × 0.5 = 1.0`)
- Rewards content similar to what user enjoys

**Reason String**: `"+completion_bonus"`

---

#### 4E. Cold Start Fallback

```javascript
if (!personalized || !userId || Object.keys(affinities).length === 0) {
  if (reasons.length === 0) {
    reasons.push('trending');
  }
}
```

**What it does:**
- If no personalization signals available:
  - Falls back to recency + editorial only
  - Adds "trending" reason if no other reasons
- Ensures all users get a feed (even anonymous)

---

### Step 5: Filter Recently Completed Videos

```javascript
if (recentCompletions.has(video.id)) {
  return null; // Skip this video
}
```

**What it does:**
- Excludes videos user completed in last 7 days
- Prevents showing same content repeatedly
- Returns `null` for filtered videos

---

### Step 6: Rank and Limit

```javascript
const scoredVideos = allVideos
  .map(video => { /* scoring logic */ })
  .filter(v => v !== null) // Remove filtered videos
  .sort((a, b) => b.score - a.score) // Sort descending by score
  .slice(0, limit); // Take top N
```

**What it does:**
1. **Map**: Score each video (returns null for filtered)
2. **Filter**: Remove nulls (recently completed videos)
3. **Sort**: Rank by score (highest first)
4. **Slice**: Take top `limit` videos (default: 20, max: 50)

**Example Result:**
```javascript
[
  { videoId: "v_001", score: 28.5, reason: ["tag_affinity:fitness", "+recent"] },
  { videoId: "v_003", score: 15.2, reason: ["+editorial_boost:5.0"] },
  { videoId: "v_005", score: 12.8, reason: ["+recent"] },
  // ... up to limit
]
```

---

### Step 7: Format Response

```javascript
return {
  tenantId,
  userId: userId || null,
  personalized,
  items: scoredVideos,
  generatedAt: unixMsToISO(nowMs()),
};
```

**What it does:**
- Formats final response object
- Includes metadata (tenantId, userId, personalized flag)
- Includes ranked video items
- Includes generation timestamp

---

## Example Flow

### Scenario: Personalized Feed for Active User

**Input:**
```javascript
tenantId: "tenantA"
userId: "hashed123"
limit: 20
personalized: true
```

**Step-by-Step:**

1. **Get weights**: `{ tag_affinity_weight: 3.0, recency_weight: 2.0, ... }`
2. **Get videos**: 50 active videos for tenantA
3. **Get affinities**: `{ fitness: 7.5, mma: 2.0 }`
4. **Get completions**: `Set(["v_001", "v_005"])`
5. **Score videos**:
   - Video "v_002" (tags: ["fitness", "mma"]):
     - Tag affinity: `(7.5 + 2.0) × 3.0 = 28.5`
     - Recency: `0.8 × 2.0 = 1.6`
     - Editorial: `0` (no boost)
     - Completion bonus: `2.0 × 0.5 = 1.0`
     - **Total: 31.1**
   - Video "v_001" (completed): **Filtered out**
   - Video "v_003" (tags: ["comedy"]):
     - Tag affinity: `0` (user doesn't like comedy)
     - Recency: `0.9 × 2.0 = 1.8`
     - Editorial: `5.0 × 1.5 = 7.5`
     - **Total: 9.3**
6. **Rank**: Sort by score descending
7. **Limit**: Take top 20
8. **Return**: Formatted feed response

**Result:**
- Video "v_002" ranks #1 (score: 31.1)
- Video "v_003" ranks lower (score: 9.3)
- Video "v_001" excluded (recently completed)

---

## Edge Cases Handled

### 1. Empty Video Catalog
```javascript
if (allVideos.length === 0) {
  return { items: [], personalized: false };
}
```

### 2. Anonymous User (no userId)
```javascript
if (!personalized || !userId) {
  // Skip personalization, use recency + editorial only
}
```

### 3. Cold Start (no user affinities)
```javascript
if (Object.keys(affinities).length === 0) {
  // Fall back to trending (recency + editorial)
}
```

### 4. Recently Completed Videos
```javascript
if (recentCompletions.has(video.id)) {
  return null; // Exclude from feed
}
```

### 5. Error Handling
```javascript
try {
  // ... feed generation
} catch (error) {
  logger.error('Error generating feed', { ... });
  throw error; // Propagate to route handler
}
```

---

## Performance Characteristics

### Time Complexity
- **O(n)** where n = number of videos per tenant
- Linear scan through videos
- Sorting: O(n log n) (but n is typically < 100)

### Caching Impact
- **Tenant weights**: Cached 5min (rarely changes)
- **Video catalog**: Cached 60s (freshness requirement)
- **User affinities**: Cached 5min (user signal lag)
- **Feed response**: Cached 20s (route level)

### Typical Performance
- **Cache hit**: <10ms (just return cached feed)
- **Cache miss**: 50-150ms (score + rank 50 videos)
- **Database queries**: Minimized via caching

---

## Dependencies & Interactions

```
FeedService
├── TenantService
│   ├── getWeights(tenantId) → Ranking weights
│   └── Uses: Database + Cache (5min TTL)
│
├── VideoService
│   ├── getVideosForTenant(tenantId) → Video catalog
│   ├── computeRecencyScore(createdAt) → Time-decay score
│   ├── getEditorialBoost(tenantId, videoId) → Manual boost
│   └── getRecentCompletions(tenantId, userId) → Excluded videos
│   └── Uses: Database + Cache (60s TTL)
│
└── AffinityService
    ├── getUserTagAffinities(tenantId, userId) → User preferences
    ├── getTagAffinityScore(affinities, videoTags) → Affinity calculation
    └── Uses: Database + Cache (5min TTL)
```

---

## Key Design Decisions

### 1. **Heuristic Scoring (not ML)**
- **Why**: Faster to implement, easier to debug, explainable
- **Trade-off**: Less sophisticated than ML, but sufficient for MVP

### 2. **Multi-Factor Scoring**
- **Why**: Balances multiple signals (preferences, recency, editorial)
- **Trade-off**: Requires tuning weights per tenant

### 3. **Exclude Recent Completions**
- **Why**: Prevents showing same content repeatedly
- **Trade-off**: 7-day window might be too short/long for some users

### 4. **Cold Start Fallback**
- **Why**: Ensures all users get a feed (even anonymous)
- **Trade-off**: Less personalized, but better than no feed

### 5. **Reason Array**
- **Why**: Explains why each video ranked (debugging, transparency)
- **Trade-off**: Adds computation overhead, but valuable for debugging

---

## Testing Considerations

### What to Test

1. **Scoring Logic**:
   - Tag affinity calculation
   - Recency score decay
   - Editorial boost application
   - Completion bonus logic

2. **Filtering**:
   - Recent completions exclusion
   - Empty catalog handling

3. **Ranking**:
   - Sort order (descending by score)
   - Limit enforcement

4. **Edge Cases**:
   - Anonymous users
   - Cold start (no affinities)
   - Empty results

### Mock Dependencies

```javascript
const mockTenantService = {
  getWeights: jest.fn(() => ({ tag_affinity_weight: 2.0, ... }))
};

const mockVideoService = {
  getVideosForTenant: jest.fn(() => [...videos]),
  computeRecencyScore: jest.fn(() => 0.8),
  // ...
};

const feedService = new FeedService(
  mockTenantService,
  mockVideoService,
  mockAffinityService
);
```

---

## Summary

`FeedService` is the **brain** of the personalization system:

1. **Orchestrates** data gathering from multiple sources
2. **Scores** videos using multi-factor algorithm
3. **Ranks** videos by relevance to user
4. **Filters** inappropriate content (recent completions)
5. **Returns** personalized feed with explanations

**Key Strengths:**
- ✅ Clear separation of concerns (delegates to other services)
- ✅ Handles edge cases gracefully
- ✅ Provides explainable results (reason array)
- ✅ Supports both personalized and non-personalized feeds

**Areas for Improvement:**
- ⚠️ Method is long (137 lines) - could be broken down
- ⚠️ Scoring logic could be extracted to separate service
- ⚠️ Magic numbers (0.7, 2, 0.5) should be constants

