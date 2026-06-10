#!/usr/bin/env node

/**
 * HTTP Transport Authentication Test Client
 *
 * Tests MCP HTTP server authentication against:
 * - GET /mcp/health
 * - POST /mcp
 *
 * Usage:
 *   node tests/e2e/http-auth-client.js [base-url]
 *
 * Example:
 *   node tests/e2e/http-auth-client.js http://localhost:3000/mcp
 */

import http from 'http';
import https from 'https';
import crypto from 'crypto';

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
};

const cliArg = process.argv[2];
if (cliArg === '--help' || cliArg === '-h') {
  console.log(`
HTTP Transport Authentication Test Client

Usage:
  node tests/e2e/http-auth-client.js [base-url]

Examples:
  node tests/e2e/http-auth-client.js
  node tests/e2e/http-auth-client.js http://localhost:3000/mcp

Required env for test execution:
  MCP_SERVER_AUTH_TYPE=bearer|api_key|jwt

Credential env by auth type:
  bearer -> MCP_AUTH_TOKEN
  api_key -> MCP_API_KEY
  jwt -> JWT_SECRET
`);
  process.exit(0);
}

const BASE_URL = cliArg || 'http://localhost:3000/mcp';
const AUTH_TYPE = process.env.MCP_SERVER_AUTH_TYPE || 'bearer';
const VALID_BEARER_TOKEN = process.env.MCP_AUTH_TOKEN || '';
const VALID_API_KEY = process.env.MCP_API_KEY || '';
const JWT_SECRET = process.env.JWT_SECRET || '';

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function createHs256Jwt(secret, payloadOverrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    sub: 'e2e-test-client',
    iat: now,
    exp: now + 300,
    ...payloadOverrides,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${signingInput}.${signature}`;
}

function getValidHeaders() {
  if (AUTH_TYPE === 'bearer') {
    return VALID_BEARER_TOKEN
      ? { Authorization: `Bearer ${VALID_BEARER_TOKEN}` }
      : {};
  }

  if (AUTH_TYPE === 'api_key') {
    return VALID_API_KEY
      ? { 'X-API-Key': VALID_API_KEY }
      : {};
  }

  if (AUTH_TYPE === 'jwt') {
    return JWT_SECRET
      ? { Authorization: `Bearer ${createHs256Jwt(JWT_SECRET)}` }
      : {};
  }

  return {};
}

function getInvalidHeaders() {
  if (AUTH_TYPE === 'bearer') {
    return { Authorization: 'Bearer invalid-token' };
  }

  if (AUTH_TYPE === 'api_key') {
    return { 'X-API-Key': 'invalid-api-key' };
  }

  if (AUTH_TYPE === 'jwt') {
    return JWT_SECRET
      ? { Authorization: `Bearer ${createHs256Jwt('wrong-secret')}` }
      : { Authorization: 'Bearer invalid.jwt.token' };
  }

  return {};
}

function getMissingAuthExpectedMessage() {
  if (AUTH_TYPE === 'api_key') {
    return 'Invalid API key';
  }
  if (AUTH_TYPE === 'jwt') {
    return 'Missing JWT token';
  }
  return 'Missing or invalid authorization header';
}

function makeRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const client = urlObj.protocol === 'https:' ? https : http;

    const requestOptions = {
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        ...options.headers,
      },
    };

    const req = client.request(requestOptions, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, data: parsed, headers: res.headers });
        } catch {
          resolve({ status: res.statusCode, data, headers: res.headers });
        }
      });
    });

    req.on('error', reject);

    if (options.body) {
      req.write(JSON.stringify(options.body));
    }

    req.end();
  });
}

function printHeader(text) {
  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}${text}${colors.reset}`);
  console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
}

function printResult(success, message, data = null) {
  const icon = success ? '✅' : '❌';
  const color = success ? colors.green : colors.red;
  console.log(`${icon} ${color}${message}${colors.reset}`);
  if (data) {
    console.log(JSON.stringify(data, null, 2));
  }
}

async function runTests() {
  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}   MCP Proxy HTTP Auth E2E Test Client${colors.reset}`);
  console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`Auth Type: ${AUTH_TYPE}\n`);

  const results = {
    passed: 0,
    failed: 0,
    tests: [],
  };

  const validHeaders = getValidHeaders();
  const invalidHeaders = getInvalidHeaders();
  let sessionId = null;
  let firstToolName = null;

  function record(name, passed, details = undefined) {
    results.tests.push({ name, status: passed ? 'passed' : 'failed' });
    if (passed) {
      results.passed++;
    } else {
      results.failed++;
    }
    printResult(passed, name, details);
  }

  printHeader('Test 1: /mcp/health without authentication');
  try {
    const response = await makeRequest(`${BASE_URL}/health`);
    const passed =
      response.status === 401 &&
      response.data &&
      response.data.error === getMissingAuthExpectedMessage();
    record('Health endpoint rejects missing auth', passed, response);
  } catch (error) {
    record('Health endpoint rejects missing auth', false, { error: error.message });
  }

  printHeader('Test 2: /mcp/health with invalid authentication');
  try {
    const response = await makeRequest(`${BASE_URL}/health`, {
      headers: invalidHeaders,
    });
    const passed = response.status === 401;
    record('Health endpoint rejects invalid auth', passed, response);
  } catch (error) {
    record('Health endpoint rejects invalid auth', false, { error: error.message });
  }

  printHeader('Test 3: /mcp/health with valid authentication');
  try {
    const response = await makeRequest(`${BASE_URL}/health`, {
      headers: validHeaders,
    });
    const passed = response.status === 200 && response.data?.status === 'healthy';
    record('Health endpoint accepts valid auth', passed, response);
  } catch (error) {
    record('Health endpoint accepts valid auth', false, { error: error.message });
  }

  printHeader('Test 4: POST /mcp initialize without authentication');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: {
            name: 'test-http-auth-client',
            version: '1.0.0',
          },
        },
      },
    });
    const passed = response.status === 401;
    record('Initialize rejects missing auth', passed, response);
  } catch (error) {
    record('Initialize rejects missing auth', false, { error: error.message });
  }

  printHeader('Test 5: POST /mcp initialize with invalid authentication');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: invalidHeaders,
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: {
            name: 'test-http-auth-client',
            version: '1.0.0',
          },
        },
      },
    });
    const passed = response.status === 401;
    record('Initialize rejects invalid auth', passed, response);
  } catch (error) {
    record('Initialize rejects invalid auth', false, { error: error.message });
  }

  printHeader('Test 6: POST /mcp initialize with valid authentication');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: validHeaders,
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: {
            name: 'test-http-auth-client',
            version: '1.0.0',
          },
        },
      },
    });
    const passed = response.status === 200 && !!response.data?.result;
    sessionId = response.headers['mcp-session-id'];
    record('Initialize accepts valid auth', passed, {
      status: response.status,
      hasResult: !!response.data?.result,
      sessionId,
    });
  } catch (error) {
    record('Initialize accepts valid auth', false, { error: error.message });
  }

  printHeader('Test 7: POST /mcp tools/list with valid authentication');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: {
        ...validHeaders,
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      },
      body: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/list',
      },
    });

    const tools = response.data?.result?.tools || [];
    firstToolName = tools[0]?.name || null;
    const passed = response.status === 200 && tools.length > 0;

    record('Tools list succeeds with valid auth', passed, {
      status: response.status,
      toolCount: tools.length,
      sampleTools: tools.slice(0, 3).map((tool) => tool.name),
    });
  } catch (error) {
    record('Tools list succeeds with valid auth', false, { error: error.message });
  }

  printHeader('Test 8: POST /mcp tools/call with valid authentication');
  try {
    let toolName = firstToolName;
    let toolArgs = {};

    if (toolName === 'jsonplaceholder.get_post') {
      toolArgs = { id: 1 };
    } else if (toolName === 'jsonplaceholder.get_user') {
      toolArgs = { id: 1 };
    }

    if (!toolName) {
      throw new Error('No tool available from tools/list response');
    }

    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: {
        ...validHeaders,
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      },
      body: {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: toolArgs,
        },
      },
    });

    const hasContent = !!response.data?.result?.content?.length;
    const passed = response.status === 200 && hasContent;

    record('Tool call succeeds with valid auth', passed, {
      status: response.status,
      toolName,
      preview: hasContent ? response.data.result.content[0].text.substring(0, 120) : null,
    });
  } catch (error) {
    record('Tool call succeeds with valid auth', false, { error: error.message });
  }

  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}Test Summary${colors.reset}`);
  console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);
  console.log(`Total Tests: ${results.passed + results.failed}`);
  console.log(`${colors.green}Passed: ${results.passed}${colors.reset}`);
  console.log(`${colors.red}Failed: ${results.failed}${colors.reset}`);
  console.log(`Success Rate: ${((results.passed / (results.passed + results.failed)) * 100).toFixed(1)}%\n`);

  results.tests.forEach((test, index) => {
    const icon = test.status === 'passed' ? '✅' : '❌';
    console.log(`${icon} ${index + 1}. ${test.name}`);
  });

  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);
  process.exit(results.failed > 0 ? 1 : 0);
}

runTests().catch((error) => {
  console.error(`${colors.red}Fatal error:${colors.reset}`, error);
  process.exit(1);
});
