# MCP Proxy Service - Architecture

## Overview

An MCP (Model Context Protocol) proxy service built with TypeScript that bridges LLM clients with existing RESTful microservices. The proxy provides enterprise-grade features including circuit breaking, rate limiting, access control, and automatic schema generation from OpenAPI specifications.

## Key Requirements

1. **Non-invasive**: No changes to existing microservices
2. **Protocol Translation**: MCP ↔ REST API
3. **Dynamic Tool Registration**: Configure REST APIs as MCP tools
4. **OpenAPI Import**: Automatically generate tool definitions from OpenAPI/Swagger specs
5. **Transport Agnostic**: Supports stdio and HTTP (Streamable HTTP with SSE) transports
6. **Enterprise Features**:
   - Circuit breaker pattern for fault tolerance
   - Rate limiting for API protection
   - Access control with role-based permissions
   - Multiple authentication strategies
   - Request/response validation
   - Comprehensive logging and monitoring

## Architecture Diagram

```mermaid
graph TB
    A[LLM Client] -->|MCP Protocol| B[Transport Layer]
    
    B --> B1[Stdio Transport]
    B --> B2[HTTP Transport]
    
    B1 --> C[MCP Engine]
    B2 --> C
    
    C --> D[Tool Registry]
    C --> E[Request Pipeline]
    
    E --> F[Access Control]
    F --> G[Rate Limiter]
    G --> H[Validator]
    H --> I[Auth Manager]
    I --> J[REST Client + Circuit Breaker]
    
    J -->|HTTP| K[Microservice 1]
    J -->|HTTP| L[Microservice 2]
    J -->|HTTP| M[Microservice N]
    
    N[Config Loader] --> D
    N --> O[OpenAPI Parser]
    O --> D
    
    P[Health Checker] --> C
    Q[Metrics Collector] --> C
```

## Project Structure

```
mcp-proxy/
├── src/
│   ├── core/
│   │   └── mcp-engine.ts              # Transport-agnostic MCP protocol engine
│   ├── transport/
│   │   ├── index.ts                    # Transport exports
│   │   ├── types.ts                    # ITransport interface, configs, states
│   │   ├── factory.ts                  # Transport factory (createTransport)
│   │   ├── stdio-transport.ts          # Stdio transport implementation
│   │   └── http-transport.ts           # HTTP transport (Streamable HTTP + SSE)
│   ├── server/
│   │   ├── index.ts                    # Legacy MCP server entry point
│   │   ├── mcp-server.ts              # Legacy MCP server (pre-transport refactor)
│   │   ├── unified-server.ts          # Main entry: CLI arg parsing + bootstrap
│   │   └── tool-registry.ts           # Dynamic tool registration
│   ├── config/
│   │   ├── loader.ts                   # YAML/JSON configuration loader
│   │   ├── schema.ts                   # Zod validation schemas
│   │   └── openapi-parser.ts           # OpenAPI/Swagger → tool config parser
│   ├── rest/
│   │   ├── client.ts                   # Axios HTTP client with circuit breaker + retry
│   │   └── transformer.ts             # Response transformation (JSON, text, XML)
│   ├── auth/
│   │   ├── manager.ts                  # Auth strategy manager
│   │   ├── types.ts                    # Auth types
│   │   └── strategies/
│   │       ├── api-key.ts
│   │       ├── bearer.ts
│   │       ├── basic.ts
│   │       └── oauth2.ts
│   ├── middleware/
│   │   ├── rate-limiter.ts             # Rate limiting (fixed/sliding window, token bucket)
│   │   ├── access-control.ts           # RBAC implementation
│   │   └── validator.ts                # Request parameter validation
│   ├── monitoring/
│   │   ├── metrics.ts                  # Prometheus-style metrics collector
│   │   ├── health.ts                   # Health checker (ping + circuit breaker state)
│   │   └── http-server.ts             # Monitoring HTTP server (/health, /metrics)
│   ├── types/
│   │   └── config.ts                   # ProxyConfig, ServiceConfig, ToolConfig types
│   ├── utils/
│   │   ├── errors.ts                   # Custom error classes (ProxyError, toProxyError)
│   │   └── logger.ts                   # Winston structured logging
│   └── cli/
│       ├── index.ts                    # CLI entry point (commander)
│       └── commands/
│           ├── generate.ts             # Generate config from OpenAPI
│           ├── validate.ts             # Validate configuration
│           └── serve.ts                # Start server
├── config/
│   ├── services.yaml                   # Service definitions
│   ├── example-services.yaml           # Example configurations
│   └── openapi/
│       └── example-user-api.yaml       # Example OpenAPI spec
├── tests/
│   ├── unit/
│   │   ├── config/
│   │   │   └── schema.test.ts          # Zod schema validation tests
│   │   ├── core/
│   │   │   └── mcp-engine-template.test.ts  # Template injection tests
│   │   ├── middleware/
│   │   │   ├── access-control.test.ts
│   │   │   └── validator.test.ts
│   │   ├── monitoring/
│   │   │   └── health.test.ts          # Health checker tests
│   │   ├── rest/
│   │   │   └── client-ping.test.ts     # REST client ping tests
│   │   └── transport/
│   │       └── constant-time-equals.test.ts  # Timing-safe comparison tests
│   └── e2e/
│       ├── stdio-client.js             # Stdio transport E2E
│       ├── http-client.js              # HTTP transport E2E
│       ├── http-auth-client.js         # HTTP auth E2E
│       └── cancellation.js             # Request cancellation E2E
├── Dockerfile                          # Multi-stage production build
├── docker-compose.yaml                 # Docker Compose (proxy + Redis)
├── package.json
├── tsconfig.json
└── jest.config.js                      # ts-jest ESM preset
```

## Core Components

### 1. MCP Engine (`src/core/mcp-engine.ts`)

The transport-agnostic core that handles all MCP protocol logic:

- Registers MCP request handlers (ListTools, CallTool, Cancellation)
- Orchestrates the request pipeline (access control → rate limit → validate → auth → REST call)
- Manages request lifecycle with AbortController for cancellation support
- Builds request bodies from templates with JSON-escaped variable substitution
- Transforms REST responses into MCP tool results

### 2. Transport Layer (`src/transport/`)

Abstraction layer that decouples MCP protocol from communication mechanism:

- **ITransport interface**: Defines lifecycle (initialize → connect → start → stop) and stats
- **TransportState enum**: Tracks lifecycle states (IDLE → INITIALIZING → CONNECTED → READY)
- **StdioTransport**: Process-based stdin/stdout communication (default)
- **HTTPTransport**: Express-based HTTP with StreamableHTTPServerTransport from MCP SDK
  - Session management with cryptographic session IDs (`crypto.randomUUID()`)
  - Built-in auth middleware (bearer, API key, JWT with HMAC-SHA256, basic)
  - CORS, rate limiting, TLS support
  - Timing-safe token comparison to prevent timing attacks

### 3. Unified Server (`src/server/unified-server.ts`)

Single entry point for all transport modes:

```bash
node dist/server/unified-server.js --transport stdio          # Default
node dist/server/unified-server.js --transport http --port 3000
```

Parses CLI arguments, loads config, creates MCPEngine, instantiates the appropriate transport, and handles graceful shutdown (SIGINT/SIGTERM).

### 4. Configuration System (`src/config/`)

**Zod-validated YAML configuration:**
- `schema.ts`: Full Zod schemas for ProxyConfig, ServiceConfig, ToolConfig, auth, rate limits, circuit breakers, health checks
- `loader.ts`: Loads YAML/JSON config files with environment variable interpolation
- `openapi-parser.ts`: Generates ServiceConfig from OpenAPI/Swagger specs

### 5. REST Client (`src/rest/client.ts`)

Axios-based HTTP client with:
- **Circuit breaker** (opossum): Configurable error threshold, timeout, volume threshold, half-open recovery
- **Retry with jittered exponential backoff**: Prevents thundering herd on failure recovery
- **Path parameter substitution**: `{param}` placeholders replaced with `replaceAll` + URI encoding
- **Request cancellation**: AbortSignal propagation from MCP layer
- **Ping**: Health check endpoint with response time measurement

### 6. Middleware Pipeline

**Access Control (`access-control.ts`):**
- Role-based (allowed_roles) and permission-based (required_permissions) checks
- Per-service and per-tool access rules
- User context extracted from MCP request metadata

**Rate Limiter (`rate-limiter.ts`):**
- Strategies: fixed_window, sliding_window, token_bucket
- Per-service + per-user keying
- Redis backend support for distributed deployments
- In-memory fallback via rate-limiter-flexible

**Validator (`validator.ts`):**
- Parameter type checking (string, number, boolean, object, array)
- Validation rules: pattern, min/max length, min/max value, format (email, url, uuid, date), enum

### 7. Authentication (`src/auth/`)

Strategy-based auth with automatic credential injection:
- **API Key**: Header or query parameter placement
- **Bearer**: Token from environment variable
- **Basic**: Base64-encoded username:password
- **OAuth2**: Client credentials flow with token caching

### 8. Monitoring (`src/monitoring/`)

- **HealthChecker**: Pings service health endpoints, reports circuit breaker state, computes overall status (healthy/degraded/unhealthy)
- **MetricsCollector**: Prometheus-style counters and histograms for requests, errors, durations, tool executions
- **HTTP Server**: Exposes `/health`, `/ready`, `/alive`, `/metrics` endpoints

## Request Flow

```mermaid
sequenceDiagram
    participant Client as LLM Client
    participant Transport as Transport (stdio/HTTP)
    participant Engine as MCP Engine
    participant AC as Access Control
    participant RL as Rate Limiter
    participant Val as Validator
    participant Auth as Auth Manager
    participant REST as REST Client (Circuit Breaker)
    participant API as Microservice

    Client->>Transport: MCP tool_call
    Transport->>Engine: CallToolRequest
    Engine->>AC: assertAccess(user, tool)
    AC-->>Engine: OK
    Engine->>RL: assertLimit(service, user)
    RL-->>Engine: OK
    Engine->>Val: assertValid(args, schema)
    Val-->>Engine: OK
    Engine->>Auth: authenticate(service.auth)
    Auth-->>Engine: Auth headers
    Engine->>REST: request(method, path, params, signal)
    REST->>API: HTTP Request
    API-->>REST: HTTP Response
    REST-->>Engine: RestResponse
    Engine->>Engine: Transform response
    Engine-->>Transport: MCP tool_result
    Transport-->>Client: Response
```

## Technology Stack

### Runtime Dependencies
| Package | Purpose |
|---------|---------|
| `@modelcontextprotocol/sdk` | MCP protocol implementation |
| `axios` | HTTP client |
| `opossum` | Circuit breaker |
| `rate-limiter-flexible` | Rate limiting |
| `zod` | Schema validation |
| `winston` | Structured logging |
| `prom-client` | Prometheus metrics |
| `express` | HTTP transport server |
| `@apidevtools/swagger-parser` | OpenAPI parsing |
| `js-yaml` / `yaml` | YAML config parsing |
| `commander` | CLI framework |
| `dotenv` | Environment variable loading |
| `ioredis` | Redis client (distributed rate limiting) |

### Development Dependencies
| Package | Purpose |
|---------|---------|
| `typescript` | Type safety |
| `jest` + `ts-jest` | Testing (ESM preset) |
| `tsx` | TypeScript execution (dev mode) |
| `eslint` + `prettier` | Linting and formatting |

## Security Measures

1. **JSON Template Injection Prevention**: Template variable substitution uses `JSON.stringify().slice(1,-1)` to escape injected quotes/backslashes
2. **Timing-Safe Token Comparison**: `constantTimeEquals` pads buffers to equal length before `crypto.timingSafeEqual` — no length-based timing leak
3. **Cryptographic Session IDs**: `crypto.randomUUID()` instead of predictable `Math.random()`
4. **JWT Validation**: HMAC-SHA256 signature verification with constant-time comparison
5. **Input Validation**: Zod schemas at config load; per-tool parameter validation at runtime
6. **Credential Management**: All secrets via environment variables, never in config files

## Deployment

### Docker
```bash
docker build -t mcp-proxy .
docker run -p 3000:3000 -v ./config:/app/config:ro --env-file .env mcp-proxy
```

### Docker Compose
```bash
docker-compose up  # Starts proxy + Redis
```

### CLI Commands
```bash
npm run start:stdio         # Stdio transport (default)
npm run start:http          # HTTP transport on port 3000
npm run cli -- generate     # Generate config from OpenAPI
npm run cli -- validate     # Validate configuration
```

## Testing

```bash
npm test                    # Unit tests (Jest)
npm run test:e2e            # E2E: stdio + cancellation
npm run test:http           # E2E: HTTP transport
npm run test:http:auth      # E2E: HTTP with auth
npm run test:all            # Unit + E2E
npm run typecheck           # TypeScript type checking
```

### Test Coverage Areas
- Config schema validation (Zod)
- Template body injection prevention
- Health checker (ping, circuit breaker state, multi-service)
- REST client ping (timeout, errors, response time)
- Access control middleware
- Request validator
- Timing-safe comparison
