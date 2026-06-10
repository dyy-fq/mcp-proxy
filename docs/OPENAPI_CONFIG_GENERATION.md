# OpenAPI Configuration Generation Guide

Generate MCP Proxy service configurations automatically from OpenAPI 3.x and Swagger 2.0 specifications.

## Table of Contents

- [Overview](#overview)
- [CLI Command Reference](#cli-command-reference)
- [How It Works](#how-it-works)
- [Basic Usage](#basic-usage)
- [Authentication Options](#authentication-options)
- [Filtering Operations](#filtering-operations)
- [Enterprise Features](#enterprise-features)
- [Generated Output Structure](#generated-output-structure)
- [Working with Existing Microservices](#working-with-existing-microservices)
- [Advanced Examples](#advanced-examples)
- [Troubleshooting](#troubleshooting)

---

## Overview

The `generate` command reads an OpenAPI/Swagger specification file and produces a ready-to-use YAML configuration for the MCP Proxy. Each API operation becomes an MCP tool that LLM clients can invoke.

**Supported specifications:**
- OpenAPI 3.0.x / 3.1.x
- Swagger 2.0

**What gets generated:**
- Tool definitions with names, descriptions, HTTP methods, and paths
- Parameter definitions with types, validation rules, and location (path/query/header/body)
- Request body schemas flattened into parameters
- Response code mappings (success and error codes)
- Authentication configuration
- Circuit breaker and rate limiting (optional)

---

## CLI Command Reference

```bash
npm run cli -- generate [options]
```

### Required Options

| Flag | Description |
|------|-------------|
| `-i, --openapi <path>` | Path to OpenAPI/Swagger spec file (YAML or JSON) |
| `-n, --service-name <name>` | Name for the generated service |
| `-u, --base-url <url>` | Base URL of the target API |
| `-o, --output <path>` | Output file path for generated YAML config |

### Optional Flags

| Flag | Description |
|------|-------------|
| `--auth-type <type>` | Authentication type: `bearer`, `api_key`, `basic`, `oauth2` |
| `--auth-token-env <var>` | Environment variable name for auth credentials |
| `--include-operations <ids>` | Comma-separated operationIds to include (whitelist) |
| `--exclude-operations <ids>` | Comma-separated operationIds to exclude (blacklist) |
| `--include-tags <tags>` | Comma-separated tags to include |
| `--exclude-tags <tags>` | Comma-separated tags to exclude |
| `--circuit-breaker` | Enable circuit breaker with defaults |
| `--rate-limit` | Enable rate limiting with defaults |

---

## How It Works

### Parsing Pipeline

```
OpenAPI Spec File
       │
       ▼
┌─────────────────────┐
│  Spec Validation    │  @apidevtools/swagger-parser validates
│  & Dereferencing    │  and resolves all $ref pointers
└─────────────────────┘
       │
       ▼
┌─────────────────────┐
│  Version Detection  │  Detects OpenAPI 3.x vs Swagger 2.0
└─────────────────────┘
       │
       ▼
┌─────────────────────┐
│  Path Iteration     │  Iterates all paths and HTTP methods
└─────────────────────┘
       │
       ▼
┌─────────────────────┐
│  Operation Filter   │  Applies include/exclude filters
└─────────────────────┘
       │
       ▼
┌─────────────────────┐
│  Tool Generation    │  Converts each operation to a tool config
└─────────────────────┘
       │
       ▼
┌─────────────────────┐
│  YAML Output        │  Writes structured YAML config file
└─────────────────────┘
```

### Tool Name Generation

Tool names are derived in priority order:

1. **operationId** (if present in the spec) → used directly as the tool name
2. **Generated from method + path** → `{method}_{cleaned_path}`

Path cleaning rules:
- Leading `/` is removed
- Path parameters `{param}` become `by_param`
- Non-alphanumeric characters become `_`
- Consecutive underscores are collapsed
- Leading/trailing underscores are trimmed

**Examples:**

| Method | Path | operationId | Tool Name |
|--------|------|-------------|-----------|
| GET | /users | listUsers | `listUsers` |
| GET | /users/{userId} | getUserById | `getUserById` |
| POST | /users | — | `post_users` |
| GET | /users/{userId}/profile | — | `get_users_by_userId_profile` |
| DELETE | /orders/{orderId}/items/{itemId} | — | `delete_orders_by_orderId_items_by_itemId` |

### Parameter Extraction

Parameters are extracted from three sources:

1. **Path parameters** (`in: path`) — marked as `required: true`, location `path`
2. **Query parameters** (`in: query`) — location `query`
3. **Request body properties** (OpenAPI 3.x `requestBody`) — each top-level property becomes a parameter with location `body`

### Type Mapping

| OpenAPI Type | MCP Proxy Type |
|-------------|----------------|
| `string` | `string` |
| `integer` | `number` |
| `number` | `number` |
| `boolean` | `boolean` |
| `array` | `array` |
| `object` | `object` |

### Validation Rule Extraction

The parser extracts these validation constraints from parameter schemas:

| OpenAPI Schema Property | Generated Validation Rule |
|------------------------|--------------------------|
| `pattern` | `pattern` (regex) |
| `minLength` | `min_length` |
| `maxLength` | `max_length` |
| `minimum` | `minimum` |
| `maximum` | `maximum` |
| `format` | `format` (email, url, uuid, date, date-time) |
| `enum` | `enum` (allowed values list) |

### Response Code Mapping

The parser categorizes HTTP response codes from the spec:

- **2xx codes** → `success_codes` array
- **4xx and 5xx codes** → `error_codes` array
- **Defaults** (if none specified): success `[200]`, error `[400, 404, 500]`

### Operation Filtering Logic

Filters are applied in this order:

1. **includeOperations** — If set, only operations with matching operationId pass
2. **excludeOperations** — If set, operations with matching operationId are skipped
3. **includeTags** — If set, operation must have at least one matching tag
4. **excludeTags** — If set, operation must NOT have any matching tag

Operations without an `operationId` are not affected by operationId-based filters.
Operations without `tags` are not affected by tag-based filters.

---

## Basic Usage

### Minimal Generation

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/generated-user-service.yaml
```

**Output:**
```
🔄 Generating service configuration from OpenAPI spec...

✅ Service configuration generated successfully!

📄 Output file: ./config/generated-user-service.yaml
🔧 Service: user_service
🛠️  Tools generated: 6

Generated tools:
  1. listUsers - List all users
  2. createUser - Create a new user
  3. getUserById - Get user by ID
  4. updateUser - Update user
  5. deleteUser - Delete user
  6. getUserProfile - Get user profile
```

### Generated YAML (from example-user-api.yaml)

```yaml
version: "1.0"
services:
  - name: user_service
    description: API for managing user accounts
    base_url: https://api.example.com/v1
    tools:
      - name: listUsers
        description: List all users
        method: GET
        path: /users
        parameters:
          - name: page
            type: number
            required: false
            description: Page number for pagination
            in: query
            validation:
              minimum: 1
          - name: limit
            type: number
            required: false
            description: Number of users per page
            in: query
            validation:
              minimum: 1
              maximum: 100
          - name: status
            type: string
            required: false
            description: Filter by user status
            in: query
            validation:
              enum:
                - active
                - inactive
                - pending
        response:
          success_codes: [200]
          error_codes: [400, 500]
          transform: json

      - name: createUser
        description: Create a new user
        method: POST
        path: /users
        parameters:
          - name: username
            type: string
            required: true
            description: Unique username
            in: body
            validation:
              min_length: 3
              max_length: 50
              pattern: "^[a-zA-Z0-9_]+$"
          - name: email
            type: string
            required: true
            description: Email address
            in: body
            validation:
              format: email
          - name: full_name
            type: string
            required: true
            description: Full name of the user
            in: body
            validation:
              min_length: 1
              max_length: 100
          - name: phone
            type: string
            required: false
            description: Phone number in E.164 format
            in: body
            validation:
              pattern: '^\+?[1-9]\d{1,14}$'
        request_body:
          content_type: application/json
        response:
          success_codes: [201]
          error_codes: [400, 409]
          transform: json

      - name: getUserById
        description: Get user by ID
        method: GET
        path: "/users/{userId}"
        parameters:
          - name: userId
            type: string
            required: true
            description: Unique user identifier
            in: path
            validation:
              pattern: "^[a-zA-Z0-9-]+$"
        response:
          success_codes: [200]
          error_codes: [404, 500]
          transform: json
```

---

## Authentication Options

### Bearer Token

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n my_service \
  -u https://api.example.com \
  -o ./config/my-service.yaml \
  --auth-type bearer \
  --auth-token-env MY_SERVICE_TOKEN
```

**Generated auth config:**
```yaml
auth:
  type: bearer
  config:
    token_env: MY_SERVICE_TOKEN
```

Set the env var at runtime: `MY_SERVICE_TOKEN=your-jwt-token`

### API Key

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n payment_service \
  -u https://pay.example.com/api \
  -o ./config/payment.yaml \
  --auth-type api_key \
  --auth-token-env PAYMENT_API_KEY
```

**Generated auth config:**
```yaml
auth:
  type: api_key
  config:
    key_env: PAYMENT_API_KEY
```

### Basic Auth

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n legacy_service \
  -u https://legacy.internal/api \
  -o ./config/legacy.yaml \
  --auth-type basic \
  --auth-token-env LEGACY_SERVICE
```

**Generated auth config:**
```yaml
auth:
  type: basic
  config:
    username_env: LEGACY_SERVICE_USERNAME
    password_env: LEGACY_SERVICE_PASSWORD
```

The `--auth-token-env` value is used as a prefix: `{value}_USERNAME` and `{value}_PASSWORD`.

### OAuth2 (Client Credentials)

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n analytics_service \
  -u https://analytics.example.com/v2 \
  -o ./config/analytics.yaml \
  --auth-type oauth2 \
  --auth-token-env ANALYTICS_CLIENT_SECRET
```

**Generated auth config:**
```yaml
auth:
  type: oauth2
  config:
    client_id: client_id
    client_secret_env: ANALYTICS_CLIENT_SECRET
    token_url: https://auth.example.com/oauth/token
```

> **Note:** After generation, edit the config to set the correct `client_id` and `token_url` for your OAuth2 provider.

---

## Filtering Operations

### Include Only Specific Operations

Generate tools only for selected operations by operationId:

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-readonly.yaml \
  --include-operations "listUsers,getUserById,getUserProfile"
```

**Result:** Only 3 tools generated (read-only operations).

### Exclude Dangerous Operations

Remove destructive operations:

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-safe.yaml \
  --exclude-operations "deleteUser"
```

**Result:** 5 tools generated (deleteUser excluded).

### Include by Tag

Generate tools only for operations tagged with specific tags:

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-public.yaml \
  --include-tags "users"
```

**Result:** All operations tagged `users` are included. The `deleteUser` operation is also included because it has both `users` and `admin` tags — at least one tag matches.

### Exclude by Tag

Exclude admin-only operations:

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-no-admin.yaml \
  --exclude-tags "admin"
```

**Result:** `deleteUser` is excluded (it has the `admin` tag). All other operations pass.

### Combining Filters

Filters can be combined. All conditions must pass:

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n api_service \
  -u https://api.example.com \
  -o ./config/filtered.yaml \
  --include-tags "public" \
  --exclude-operations "deprecatedEndpoint,internalOnly"
```

---

## Enterprise Features

### Enable Circuit Breaker

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-service.yaml \
  --circuit-breaker
```

**Generated defaults:**
```yaml
circuit_breaker:
  enabled: true
  timeout: 3000          # 3s per-request timeout
  error_threshold: 50    # Open circuit at 50% error rate
  reset_timeout: 30000   # Try again after 30s
  volume_threshold: 10   # Minimum 10 requests before evaluating
```

### Enable Rate Limiting

```bash
npm run cli -- generate \
  -i ./spec.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-service.yaml \
  --rate-limit
```

**Generated defaults:**
```yaml
rate_limit:
  enabled: true
  max_requests: 100      # 100 requests per window
  window: 60000          # 60s window
  strategy: sliding_window
```

### Full Enterprise Example

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service \
  -u https://api.example.com/v1 \
  -o ./config/user-enterprise.yaml \
  --auth-type bearer \
  --auth-token-env USER_SERVICE_TOKEN \
  --exclude-tags "admin" \
  --circuit-breaker \
  --rate-limit
```

---

## Generated Output Structure

The complete generated YAML follows this structure:

```yaml
version: "1.0"
services:
  - name: <service-name>
    description: <from spec info.description or info.title>
    base_url: <provided base URL>
    auth:                          # Only if --auth-type specified
      type: <bearer|api_key|basic|oauth2>
      config: { ... }
    circuit_breaker:               # Only if --circuit-breaker flag
      enabled: true
      timeout: 3000
      error_threshold: 50
      reset_timeout: 30000
      volume_threshold: 10
    rate_limit:                    # Only if --rate-limit flag
      enabled: true
      max_requests: 100
      window: 60000
      strategy: sliding_window
    tools:
      - name: <operationId or generated name>
        description: <summary or description from spec>
        method: <GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS>
        path: <API path with {param} placeholders>
        parameters:
          - name: <param name>
            type: <string|number|boolean|object|array>
            required: <true|false>
            description: <from spec>
            in: <path|query|header|body>
            validation:            # Only if constraints exist
              pattern: <regex>
              min_length: <number>
              max_length: <number>
              minimum: <number>
              maximum: <number>
              format: <email|url|uuid|date>
              enum: [values...]
        request_body:              # Only for POST/PUT/PATCH with body
          content_type: application/json
        response:
          success_codes: [2xx codes from spec]
          error_codes: [4xx/5xx codes from spec]
          transform: json
```

---

## Working with Existing Microservices

### Step 1: Obtain or Create an OpenAPI Spec

**If your service already has a spec:**

Most frameworks can export OpenAPI specs:

| Framework | How to Get Spec |
|-----------|----------------|
| Express + swagger-jsdoc | `/api-docs` endpoint or `swagger.json` export |
| FastAPI (Python) | `/openapi.json` auto-generated |
| Spring Boot | `/v3/api-docs` with springdoc-openapi |
| NestJS | `SwaggerModule.createDocument()` |
| ASP.NET Core | `/swagger/v1/swagger.json` with Swashbuckle |
| Go (gin-swagger) | `/swagger/doc.json` |
| Rails (rswag) | `/api-docs/v1/swagger.yaml` |

Download the spec:

```bash
# Download from running service
curl https://your-service.com/api-docs -o ./config/openapi/your-service.yaml

# Or from Swagger UI JSON endpoint
curl https://your-service.com/swagger.json -o ./config/openapi/your-service.json
```

**If your service has no spec:**

Create a minimal OpenAPI spec manually. Here's a template:

```yaml
openapi: 3.0.0
info:
  title: My Service API
  version: 1.0.0
paths:
  /resource:
    get:
      operationId: listResources
      summary: List all resources
      parameters:
        - name: limit
          in: query
          schema:
            type: integer
      responses:
        '200':
          description: Success
    post:
      operationId: createResource
      summary: Create a resource
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name:
                  type: string
                description:
                  type: string
      responses:
        '201':
          description: Created
  /resource/{id}:
    get:
      operationId: getResource
      summary: Get a resource by ID
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: Success
        '404':
          description: Not found
```

### Step 2: Generate the Configuration

```bash
npm run cli -- generate \
  -i ./config/openapi/your-service.yaml \
  -n your_service \
  -u https://your-service.internal:8080 \
  -o ./config/your-service.yaml \
  --auth-type bearer \
  --auth-token-env YOUR_SERVICE_TOKEN \
  --circuit-breaker \
  --rate-limit
```

### Step 3: Review and Customize

After generation, review the output and customize:

1. **Adjust tool names** — Rename tools for clarity if auto-generated names are unclear
2. **Add request body templates** — For POST/PUT operations, add template strings:
   ```yaml
   request_body:
     content_type: application/json
     template: '{"name": "${name}", "email": "${email}"}'
   ```
3. **Tune circuit breaker** — Adjust thresholds based on your service SLA:
   ```yaml
   circuit_breaker:
     timeout: 5000        # Increase for slow services
     error_threshold: 30  # Lower for critical services
   ```
4. **Set rate limits** — Match your service's capacity:
   ```yaml
   rate_limit:
     max_requests: 50     # Reduce for expensive operations
     window: 60000
   ```
5. **Add access control** — Restrict tools by role:
   ```yaml
   access_control:
     allowed_roles: [developer, analyst]
   ```
6. **Add retry config** — Enable for idempotent operations:
   ```yaml
   retry:
     enabled: true
     max_attempts: 3
     backoff_ms: 1000
   ```

### Step 4: Validate the Configuration

```bash
npm run cli -- validate -c ./config/your-service.yaml
```

### Step 5: Test with the Proxy

```bash
# Start in stdio mode for quick testing
MCP_CONFIG_PATH=./config/your-service.yaml npm run start:stdio

# Or HTTP mode for integration testing
MCP_CONFIG_PATH=./config/your-service.yaml npm run start:http
```

### Step 6: Integrate into Main Config

Add the generated service to your main `config/services.yaml`:

```yaml
version: "1.0"
services:
  - name: existing_service
    # ... existing config ...

  # Paste or merge your generated service here
  - name: your_service
    description: Your Service API
    base_url: https://your-service.internal:8080
    # ... generated config ...
```

---

## Advanced Examples

### Multi-Service Generation

Generate configs for multiple microservices and merge:

```bash
# Generate each service config
npm run cli -- generate \
  -i ./specs/user-api.yaml \
  -n user_service \
  -u https://users.internal:8080 \
  -o ./config/generated/users.yaml \
  --auth-type bearer --auth-token-env USER_TOKEN \
  --circuit-breaker --rate-limit

npm run cli -- generate \
  -i ./specs/order-api.yaml \
  -n order_service \
  -u https://orders.internal:8080 \
  -o ./config/generated/orders.yaml \
  --auth-type api_key --auth-token-env ORDER_API_KEY \
  --circuit-breaker --rate-limit

npm run cli -- generate \
  -i ./specs/payment-api.yaml \
  -n payment_service \
  -u https://payments.internal:8080 \
  -o ./config/generated/payments.yaml \
  --auth-type oauth2 --auth-token-env PAYMENT_SECRET \
  --circuit-breaker --rate-limit
```

Then merge the generated files into a single `services.yaml` containing all services.

### Swagger 2.0 Spec

The parser handles Swagger 2.0 differences automatically:
- `swagger: "2.0"` instead of `openapi: "3.0.0"`
- `host` + `basePath` instead of `servers[]`
- `in: body` parameters with `schema` instead of `requestBody`
- `consumes`/`produces` instead of content-type in requestBody

```bash
# Works the same — parser detects version automatically
npm run cli -- generate \
  -i ./specs/legacy-swagger-v2.json \
  -n legacy_service \
  -u https://legacy.internal/api/v1 \
  -o ./config/legacy.yaml
```

### Read-Only Proxy for LLM Safety

Generate a config that only exposes GET operations:

```bash
npm run cli -- generate \
  -i ./config/openapi/example-user-api.yaml \
  -n user_service_readonly \
  -u https://api.example.com/v1 \
  -o ./config/user-readonly.yaml \
  --include-operations "listUsers,getUserById,getUserProfile"
```

This prevents the LLM from accidentally creating, updating, or deleting resources.

### Generating for API Gateway (Multiple Tags)

When your OpenAPI spec serves multiple domains:

```bash
# Public-facing tools only
npm run cli -- generate \
  -i ./specs/gateway.yaml \
  -n public_api \
  -u https://api.example.com \
  -o ./config/public.yaml \
  --include-tags "public,v2" \
  --exclude-tags "internal,deprecated"

# Internal admin tools
npm run cli -- generate \
  -i ./specs/gateway.yaml \
  -n admin_api \
  -u https://api.example.com \
  -o ./config/admin.yaml \
  --include-tags "admin,internal"
```

### Service with Complex Request Bodies

For services with nested objects or arrays in request bodies, the parser flattens top-level properties. After generation, you may need to add a `template` for proper JSON structuring:

**Generated (flat parameters):**
```yaml
- name: createOrder
  method: POST
  path: /orders
  parameters:
    - name: customer_id
      type: string
      required: true
      in: body
    - name: items
      type: array
      required: true
      in: body
    - name: shipping_address
      type: object
      required: true
      in: body
```

**After manual enhancement (add template):**
```yaml
- name: createOrder
  method: POST
  path: /orders
  parameters:
    - name: customer_id
      type: string
      required: true
      in: body
    - name: items
      type: array
      required: true
      in: body
    - name: shipping_address
      type: object
      required: true
      in: body
  request_body:
    content_type: application/json
    template: |
      {
        "customer_id": "${customer_id}",
        "items": ${items},
        "shipping_address": ${shipping_address}
      }
```

---

## Troubleshooting

### "Unsupported OpenAPI/Swagger version"

The spec must contain either `openapi: "3.x.x"` or `swagger: "2.0"` at the top level. Check your spec file format.

### No tools generated

- Verify the spec has paths defined under the `paths` key
- Check that your filter flags aren't excluding all operations
- Ensure operationIds in `--include-operations` match exactly (case-sensitive)

### $ref not resolved

The parser uses `@apidevtools/swagger-parser` with full dereferencing. If you see issues with `$ref`, ensure:
- Referenced files exist at the specified relative paths
- The spec passes validation: `npx swagger-cli validate ./spec.yaml`

### Generated names are unclear

If operations lack `operationId`, generated names come from method+path which can be verbose. Solutions:
1. Add `operationId` to your OpenAPI spec (recommended)
2. Rename tools manually in the generated YAML

### Validation rules missing

The parser only extracts validation from the immediate schema level. Deeply nested validations inside `allOf`, `oneOf`, or `anyOf` compositions are not extracted. Add these manually after generation.

### OAuth2 token_url is placeholder

When using `--auth-type oauth2`, the generated config uses `https://auth.example.com/oauth/token` as a placeholder. Edit the output to set the correct OAuth2 token endpoint for your provider.
