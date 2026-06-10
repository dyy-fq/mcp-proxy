# Rate Limiting Guide

## Overview

The MCP Proxy includes a per-service, per-user rate limiter that protects upstream microservices from excessive traffic. Rate limiting is evaluated **after** access control but **before** parameter validation and the REST call, so rejected requests never reach the upstream.

```
Request → Access Control → Rate Limiter → Validator → Auth → REST Client
```

## How It Works

### Core Mechanism

The rate limiter uses the [`rate-limiter-flexible`](https://github.com/animir/node-rate-limiter-flexible) library (v5.x). Each service gets its own limiter instance, and consumption is keyed by `{serviceId}:{userId}`:

1. On every tool call, the engine resolves the **effective rate limit config** — tool-level config takes precedence over service-level config.
2. If `enabled: false` (or no config exists), the request passes through immediately.
3. Otherwise, the limiter attempts to **consume 1 point** from the user's bucket.
4. If points remain → request proceeds.
5. If points are exhausted → a `RateLimitError` (HTTP 429) is thrown with a `retryAfter` value (in seconds) equal to the configured window.

### Key Composition

```
rate_limit:{serviceId}:{serviceId}:{userId}
```

- **serviceId**: The `name` field from your service config (e.g., `user_service`).
- **userId**: Extracted from MCP request metadata (`_meta.user_id`), or `"anonymous"` if absent.

This means limits are enforced **per user per service** — one user hitting their limit on `user_service` does not affect their quota on `payment_service`.

## Default Behavior (In-Memory)

**By default, no Redis is required.** When the `settings.redis` block is absent from your config, the rate limiter uses `RateLimiterMemory` — a fast, zero-dependency in-memory store.

### Characteristics of In-Memory Mode

| Aspect | Behavior |
|--------|----------|
| Storage | Process memory (JavaScript `Map`) |
| Persistence | None — counters reset on process restart |
| Multi-instance | Each process maintains independent counters |
| Performance | Sub-microsecond, no I/O |
| Dependencies | None (built into `rate-limiter-flexible`) |

### When In-Memory Is Sufficient

- Single-instance deployments (stdio mode, single Docker container)
- Development and local testing
- Low-traffic services where approximate limiting is acceptable
- Scenarios where a process restart resetting counters is tolerable

## Configuration

### Service-Level Rate Limit

Applies to **all tools** in the service unless a tool specifies its own override:

```yaml
services:
  - name: "user_service"
    base_url: "https://api.example.com"
    rate_limit:
      enabled: true
      max_requests: 100    # Maximum requests allowed
      window: 60000        # Time window in milliseconds (60s = 1 min)
      strategy: "sliding_window"
    tools:
      - name: "get_user"
        # ... inherits service-level rate limit
```

### Tool-Level Rate Limit (Override)

A tool can define stricter (or looser) limits that **replace** the service-level config entirely:

```yaml
tools:
  - name: "create_payment"
    rate_limit:
      enabled: true
      max_requests: 10     # Much stricter for expensive operations
      window: 60000
      strategy: "token_bucket"
```

### Configuration Fields

| Field | Type | Description |
|-------|------|-------------|
| `enabled` | boolean | Toggle rate limiting on/off |
| `max_requests` | number | Maximum requests allowed in the window |
| `window` | number | Time window in **milliseconds** |
| `strategy` | enum | Algorithm: `fixed_window`, `sliding_window`, or `token_bucket` |

### Strategy Descriptions

| Strategy | Behavior |
|----------|----------|
| `fixed_window` | Counters reset at fixed intervals. Simple, but allows bursts at window boundaries (a user can fire `max_requests` at the end of one window and again at the start of the next). |
| `sliding_window` | Smooths traffic by considering a rolling time window. Prevents boundary bursts. Generally the best default for API protection. |
| `token_bucket` | Tokens replenish at a steady rate. Allows short bursts up to `max_requests` while maintaining a sustained average rate. Good for services that tolerate short spikes. |

> **Note:** In the current implementation, `rate-limiter-flexible` maps all three strategies to its internal points-based consumption model. The `strategy` field is stored in config for documentation and future differentiation but the runtime behavior is effectively a fixed-window consumption pattern with the given `points` and `duration`.

## Redis Mode (Distributed Rate Limiting)

### When to Use Redis

Use Redis-backed rate limiting when:

- **Multiple proxy instances** share load (horizontal scaling, Kubernetes replicas)
- **Rate limits must be globally consistent** — a user's requests across any instance count toward the same quota
- **Counters must survive restarts** — you need continuity across deploys/crashes
- **You're running in production** with Docker Compose or Kubernetes

### Enabling Redis

Add the `redis` block to your global `settings`:

```yaml
version: "1.0"

settings:
  log_level: "info"
  redis:
    host: "localhost"     # Redis server hostname
    port: 6379           # Redis server port
    password: "secret"   # Optional: Redis AUTH password
    db: 0                # Optional: Redis database number (default: 0)

services:
  - name: "user_service"
    rate_limit:
      enabled: true
      max_requests: 100
      window: 60000
      strategy: "sliding_window"
    # ...
```

When `settings.redis` is present, the `MCPEngine` passes it to the `RateLimiter` constructor, which creates an `ioredis` client. All subsequent limiter instances use `RateLimiterRedis` instead of `RateLimiterMemory`.

### Redis Key Schema

Keys are stored in Redis with this pattern:

```
rate_limit:{serviceId}:{serviceId}:{userId}
```

The `keyPrefix` is `rate_limit:{serviceId}` and the consumption key is `{serviceId}:{userId}`.

### Docker Compose Setup

The project's `docker-compose.yaml` already provisions a Redis 7 Alpine instance:

```yaml
services:
  mcp-proxy:
    # ...
    depends_on:
      - redis

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis-data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 3s
      retries: 3
```

Start both services:

```bash
docker-compose up
```

### Redis Configuration for Production

For production Redis deployments, consider:

```yaml
settings:
  redis:
    host: "redis.internal.example.com"
    port: 6380
    password: "${REDIS_PASSWORD}"  # Use env var interpolation
    db: 2                          # Dedicated DB to avoid key collisions
```

**Recommendations:**
- Use a dedicated Redis database (`db: 1` or higher) to avoid key collisions with other applications
- Enable Redis persistence (RDB or AOF) if counter continuity across Redis restarts matters
- Set `maxmemory-policy` to `volatile-ttl` or `allkeys-lru` — rate limit keys have TTLs and can safely be evicted
- In Kubernetes, point to a Redis Cluster or Sentinel for high availability

## Error Handling

When a rate limit is exceeded, the proxy returns an MCP error response:

```json
{
  "error": {
    "message": "Rate limit exceeded for service user_service. Try again in 60 seconds.",
    "code": "RATE_LIMIT_ERROR",
    "details": {
      "retryAfter": 60
    }
  }
}
```

The `retryAfter` value (in seconds) is derived from `config.window / 1000`.

## API: Programmatic Access

The `RateLimiter` class exposes additional methods beyond enforcement:

| Method | Description |
|--------|-------------|
| `checkLimit(serviceId, userId, config)` | Returns `true`/`false` without throwing |
| `assertLimit(serviceId, userId, config)` | Throws `RateLimitError` if exceeded |
| `getRemainingPoints(serviceId, userId)` | Returns remaining points (-1 if unknown) |
| `resetLimit(serviceId, userId)` | Deletes the counter for a specific key |
| `close()` | Gracefully closes the Redis connection |

## Examples

### Minimal Config (In-Memory, No Rate Limiting)

```yaml
version: "1.0"
services:
  - name: "my_api"
    base_url: "https://api.example.com"
    tools:
      - name: "get_data"
        method: "GET"
        path: "/data"
        description: "Fetch data"
```

No `rate_limit` block → rate limiting is completely bypassed.

### Single Instance with Rate Limiting

```yaml
version: "1.0"
settings:
  log_level: "info"

services:
  - name: "my_api"
    base_url: "https://api.example.com"
    rate_limit:
      enabled: true
      max_requests: 200
      window: 60000
      strategy: "sliding_window"
    tools:
      - name: "get_data"
        method: "GET"
        path: "/data"
        description: "Fetch data"
```

Uses in-memory storage. 200 requests per minute per user across all tools in `my_api`.

### Multi-Instance with Redis

```yaml
version: "1.0"
settings:
  redis:
    host: "redis"
    port: 6379

services:
  - name: "my_api"
    base_url: "https://api.example.com"
    rate_limit:
      enabled: true
      max_requests: 200
      window: 60000
      strategy: "sliding_window"
    tools:
      - name: "get_data"
        method: "GET"
        path: "/data"
        description: "Fetch data"
      - name: "expensive_operation"
        method: "POST"
        path: "/process"
        description: "Run expensive computation"
        rate_limit:
          enabled: true
          max_requests: 5
          window: 60000
          strategy: "token_bucket"
```

Global 200 req/min for the service, but `expensive_operation` is capped at 5 req/min. All counters shared across instances via Redis.

### Disabling Rate Limiting for a Specific Tool

```yaml
services:
  - name: "my_api"
    rate_limit:
      enabled: true
      max_requests: 100
      window: 60000
      strategy: "fixed_window"
    tools:
      - name: "health_check"
        method: "GET"
        path: "/health"
        description: "Health check endpoint"
        rate_limit:
          enabled: false          # Exempt from rate limiting
          max_requests: 1
          window: 1000
          strategy: "fixed_window"
```

## Decision Matrix

| Scenario | Mode | Config |
|----------|------|--------|
| Local dev / stdio | In-Memory | Omit `settings.redis` |
| Single Docker container | In-Memory | Omit `settings.redis` |
| Multiple replicas behind LB | Redis | Add `settings.redis` |
| Kubernetes with HPA | Redis | Add `settings.redis` + Redis Cluster |
| Serverless / ephemeral | Redis | Add `settings.redis` (counters survive cold starts) |
| Testing / CI | In-Memory | Omit `settings.redis` (fast, no external deps) |

## Troubleshooting

### Rate limiter says "initialized with in-memory storage" but I configured Redis

Check that your `settings.redis` block is at the **root** level under `settings`, not nested under a service:

```yaml
# Correct
settings:
  redis:
    host: "localhost"
    port: 6379

# Wrong — redis under a service has no effect on the rate limiter
services:
  - name: "my_api"
    redis:  # This is invalid
      host: "localhost"
```

### Limits not being enforced

1. Verify `rate_limit.enabled: true` on the service or tool.
2. Check that the `window` value is in **milliseconds** (60000 = 1 minute, not 60).
3. If using tool-level override, note it **replaces** (not merges with) the service-level config.

### Redis connection failures

If Redis is unreachable at startup, `ioredis` will retry connections. However, if it cannot connect, rate limit checks will throw errors. Ensure:
- Redis is running and reachable (`redis-cli ping`)
- Firewall/network rules allow the connection
- Password is correct if AUTH is enabled

### Counters reset unexpectedly

- **In-memory mode**: Counters reset on every process restart. This is expected behavior.
- **Redis mode**: Counters persist across restarts. If they reset, check if Redis restarted without persistence enabled.
