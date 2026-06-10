#!/usr/bin/env node

/**
 * HTTP Transport Test Client
 * 
 * Tests the MCP Proxy HTTP transport by making RESTful API calls.
 * 
 * Usage:
 *   node test-http-client.js [base-url]
 * 
 * Example:
 *   node test-http-client.js http://localhost:3000/mcp
 */

import http from 'http';
import https from 'https';

// ANSI color codes
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
};

// Configuration
const BASE_URL = process.argv[2] || 'http://localhost:3000/mcp';
const AUTH_TOKEN = process.env.MCP_AUTH_TOKEN || '';
const API_KEY = process.env.MCP_API_KEY || '';

/**
 * Make HTTP request
 */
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

    // Add authentication if available
    if (AUTH_TOKEN) {
      requestOptions.headers['Authorization'] = `Bearer ${AUTH_TOKEN}`;
    } else if (API_KEY) {
      requestOptions.headers['X-API-Key'] = API_KEY;
    }

    const req = client.request(requestOptions, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, data: parsed, headers: res.headers });
        } catch (e) {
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

/**
 * Print section header
 */
function printHeader(text) {
  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}${text}${colors.reset}`);
  console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
}

/**
 * Print test result
 */
function printResult(success, message, data = null) {
  const icon = success ? '✅' : '❌';
  const color = success ? colors.green : colors.red;
  console.log(`${icon} ${color}${message}${colors.reset}`);
  if (data) {
    console.log(JSON.stringify(data, null, 2));
  }
}

/**
 * Run all tests
 */
async function runTests() {
  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}   MCP Proxy HTTP Transport Test Client${colors.reset}`);
  console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`Auth: ${AUTH_TOKEN ? 'Bearer Token' : API_KEY ? 'API Key' : 'None'}\n`);

  const results = {
    passed: 0,
    failed: 0,
    tests: [],
  };

  // Store session ID for subsequent requests
  let sessionId = null;

  // Test 1: Health Check
  printHeader('Test 1: Health Check');
  try {
    const response = await makeRequest(`${BASE_URL}/health`);
    if (response.status === 200 && response.data.status === 'healthy') {
      printResult(true, 'Health check passed', response.data);
      results.passed++;
      results.tests.push({ name: 'Health Check', status: 'passed' });
    } else {
      printResult(false, 'Health check failed', response);
      results.failed++;
      results.tests.push({ name: 'Health Check', status: 'failed' });
    }
  } catch (error) {
    printResult(false, `Health check error: ${error.message}`);
    results.failed++;
    results.tests.push({ name: 'Health Check', status: 'error', error: error.message });
  }

  // Test 2: Initialize MCP Session
  printHeader('Test 2: Initialize MCP Session');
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
            name: 'test-http-client',
            version: '1.0.0',
          },
        },
      },
    });
    if (response.status === 200 && response.data.result) {
      // Extract session ID from response headers
      sessionId = response.headers['mcp-session-id'];
      printResult(true, 'Session initialized successfully', {
        ...response.data.result,
        sessionId: sessionId
      });
      results.passed++;
      results.tests.push({ name: 'Initialize Session', status: 'passed' });
    } else {
      printResult(false, 'Failed to initialize session', response);
      results.failed++;
      results.tests.push({ name: 'Initialize Session', status: 'failed' });
    }
  } catch (error) {
    printResult(false, `Initialize error: ${error.message}`);
    results.failed++;
    results.tests.push({ name: 'Initialize Session', status: 'error', error: error.message });
  }

  // Test 3: List Tools
  printHeader('Test 3: List Available Tools');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: sessionId ? { 'Mcp-Session-Id': sessionId } : {},
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
      },
    });
    if (response.status === 200 && response.data.result && response.data.result.tools) {
      printResult(true, `Found ${response.data.result.tools.length} tools`);
      console.log('\nAvailable tools:');
      response.data.result.tools.forEach((tool) => {
        console.log(`  - ${tool.name}: ${tool.description}`);
      });
      results.passed++;
      results.tests.push({ name: 'List Tools', status: 'passed', count: response.data.result.tools.length });
    } else {
      printResult(false, 'Failed to list tools', response);
      results.failed++;
      results.tests.push({ name: 'List Tools', status: 'failed' });
    }
  } catch (error) {
    printResult(false, `List tools error: ${error.message}`);
    results.failed++;
    results.tests.push({ name: 'List Tools', status: 'error', error: error.message });
  }

  // Test 4: Call Tool (get_post)
  printHeader('Test 4: Call Tool - Get Post');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: sessionId ? { 'Mcp-Session-Id': sessionId } : {},
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'jsonplaceholder.get_post',
          arguments: { id: 1 },
        },
      },
    });
    if (response.status === 200 && response.data.result && response.data.result.content) {
      printResult(true, 'Successfully retrieved post');
      console.log('\nPost data:');
      // Parse the text content if it's a JSON string
      const textContent = response.data.result.content[0].text;
      try {
        const parsedData = JSON.parse(textContent);
        console.log(JSON.stringify(parsedData, null, 2).substring(0, 300) + '...');
      } catch {
        // If not JSON, display as-is
        console.log(textContent.substring(0, 300) + '...');
      }
      results.passed++;
      results.tests.push({ name: 'Call Tool - Get Post', status: 'passed' });
    } else {
      printResult(false, 'Failed to call tool', response);
      results.failed++;
      results.tests.push({ name: 'Call Tool - Get Post', status: 'failed' });
    }
  } catch (error) {
    printResult(false, `Call tool error: ${error.message}`);
    results.failed++;
    results.tests.push({ name: 'Call Tool - Get Post', status: 'error', error: error.message });
  }

  // Test 5: Error Handling (invalid tool)
  printHeader('Test 5: Error Handling - Invalid Tool');
  try {
    const response = await makeRequest(BASE_URL, {
      method: 'POST',
      headers: sessionId ? { 'Mcp-Session-Id': sessionId } : {},
      body: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'invalid.tool',
          arguments: {},
        },
      },
    });
    // MCP protocol returns errors as HTTP 200 with isError: true in result
    if (response.status === 200 && response.data.result && response.data.result.isError) {
      printResult(true, 'Error handling works correctly (MCP error response)', {
        isError: response.data.result.isError,
        errorContent: response.data.result.content[0].text.substring(0, 100) + '...'
      });
      results.passed++;
      results.tests.push({ name: 'Error Handling', status: 'passed' });
    } else if (response.status === 200 && response.data.error) {
      printResult(true, 'Error handling works correctly (JSON-RPC error)', { error: response.data.error });
      results.passed++;
      results.tests.push({ name: 'Error Handling', status: 'passed' });
    } else if (response.status >= 400) {
      printResult(true, 'Error handling works correctly (HTTP error)', { status: response.status });
      results.passed++;
      results.tests.push({ name: 'Error Handling', status: 'passed' });
    } else {
      printResult(false, 'Expected error but got success', response);
      results.failed++;
      results.tests.push({ name: 'Error Handling', status: 'failed' });
    }
  } catch (error) {
    // Network errors are expected for invalid requests
    printResult(true, 'Error handling works correctly (error expected)');
    results.passed++;
    results.tests.push({ name: 'Error Handling', status: 'passed' });
  }

  // Print summary
  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}Test Summary${colors.reset}`);
  console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);
  console.log(`Total Tests: ${results.passed + results.failed}`);
  console.log(`${colors.green}Passed: ${results.passed}${colors.reset}`);
  console.log(`${colors.red}Failed: ${results.failed}${colors.reset}`);
  console.log(`Success Rate: ${((results.passed / (results.passed + results.failed)) * 100).toFixed(1)}%\n`);

  results.tests.forEach((test, index) => {
    const icon = test.status === 'passed' ? '✅' : test.status === 'failed' ? '❌' : '⚠️';
    console.log(`${icon} ${index + 1}. ${test.name}`);
  });

  console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);

  // Exit with appropriate code
  process.exit(results.failed > 0 ? 1 : 0);
}

// Run tests
runTests().catch((error) => {
  console.error(`${colors.red}Fatal error:${colors.reset}`, error);
  process.exit(1);
});
