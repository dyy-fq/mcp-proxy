# Unit tests

## Run all unit tests
    npm test

## Watch mode
    npm run test:watch

## With coverage report
    npm run test:coverage

# E2E tests (require build first)

## Build the project
    npm run build

## Stdio transport tests (spawns server as child process)
    npm run test:stdio

## Cancellation tests
    npm run test:cancellation

## Both stdio + cancellation
    npm run test:e2e

## HTTP transport tests (requires running server)
### Terminal 1:
    npm run start:http
### Terminal 2:
    npm run test:http

## HTTP auth tests (requires server with auth enabled)
### Terminal 1: Start server with auth
    MCP_SERVER_AUTH_ENABLED=true \
    MCP_SERVER_AUTH_TYPE=bearer \
    MCP_AUTH_TOKEN=my-secret-token \
    npm run start:http

### Terminal 2: Run the auth tests
    MCP_SERVER_AUTH_TYPE=bearer \
    MCP_AUTH_TOKEN=my-secret-token \
    npm run test:http:auth

# Run everything

    npm run build && npm run test:all
