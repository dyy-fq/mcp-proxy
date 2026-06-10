# End-to-End (E2E) Tests

This directory contains end-to-end test scripts for the MCP Proxy. These are manual test scripts that start their own server instances and test the full system.

## Test Files

### 1. `stdio-client.js`
Tests the stdio transport (standard input/output).

**Usage:**
```bash
npm run test:stdio
```

**What it tests:**
- Server connection via stdio
- Tool listing
- Tool execution (get_post, list_posts, get_user)
- Error handling
- Multiple sequential requests

### 2. `http-client.js`
Tests the HTTP transport (RESTful API).

**Usage:**
```bash
# Start HTTP server first
npm run start:http

# In another terminal, run the test
npm run test:http
```

**What it tests:**
- Health check endpoint
- MCP session initialization
- Tool listing via HTTP
- Tool execution via HTTP POST
- Error handling for invalid tools

### 3. `http-auth-client.js`
Tests inbound MCP HTTP authentication for `/mcp/health` and `/mcp`.

**Usage:**
```bash
# Start HTTP server first with auth enabled
MCP_SERVER_AUTH_ENABLED=true \
MCP_SERVER_AUTH_TYPE=bearer \
MCP_AUTH_TOKEN=your-secret-token-here \
npm run start:http

# In another terminal, run the test
MCP_SERVER_AUTH_TYPE=bearer \
MCP_AUTH_TOKEN=your-secret-token-here \
npm run test:http:auth
```

**What it tests:**
- `/mcp/health` rejects missing authentication
- `/mcp/health` rejects invalid authentication
- `/mcp/health` accepts valid authentication
- `POST /mcp` initialize rejects missing authentication
- `POST /mcp` initialize rejects invalid authentication
- `POST /mcp` initialize accepts valid authentication

Supported auth modes:
- `MCP_SERVER_AUTH_TYPE=bearer` with `MCP_AUTH_TOKEN`
- `MCP_SERVER_AUTH_TYPE=api_key` with `MCP_API_KEY`
- `MCP_SERVER_AUTH_TYPE=jwt` with `JWT_SECRET`

### 4. `cancellation.js`
Tests the request cancellation feature (`notifications/cancelled`).

**Usage:**
```bash
npm run test:cancellation
```

**What it tests:**
- Normal request flow
- Cancellation notification format
- System functionality after cancellation
- Demonstrates how cancellation works

## Running All E2E Tests

```bash
# Run stdio and cancellation tests (don't require separate server)
npm run test:e2e

# Run all tests including unit tests
npm run test:all
```

## Test Structure

These tests are different from the Jest-based unit/integration tests:

- **Unit tests** (`tests/unit/`): Test individual components in isolation
- **Integration tests** (`tests/integration/`): Test component interactions
- **E2E tests** (`tests/e2e/`): Test the entire system end-to-end with real server instances

## Requirements

1. Build the project first:
   ```bash
   npm run build
   ```

2. Configure services in `config/services.yaml`

3. For HTTP tests, start the HTTP server separately

## Adding New E2E Tests

When adding new E2E test scripts:

1. Place them in this directory (`tests/e2e/`)
2. Use the project root path resolution:
   ```javascript
   const projectRoot = join(__dirname, '..', '..');
   const serverPath = join(projectRoot, 'dist', 'server', 'index.js');
   ```
3. Add npm script in `package.json`
4. Update this README

## Notes

- These tests use the MCP SDK client to connect to the server
- They provide colored console output for better readability
- They test real API calls to external services (e.g., jsonplaceholder)
- They are meant for manual testing and verification, not CI/CD automation