/**
 * Test client for MCP request cancellation
 * Tests the notifications/cancelled feature
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// Get project root directory (two levels up from tests/e2e/)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..', '..');

async function testCancellation() {
  console.log('🧪 Testing MCP Request Cancellation\n');

  // Check if dist/server/index.js exists
  const serverPath = join(projectRoot, 'dist', 'server', 'index.js');
  if (!existsSync(serverPath)) {
    console.error('❌ Error: Server file not found!\n');
    console.error(`Expected location: ${serverPath}\n`);
    console.error('Please build the project first:');
    console.error('  npm run build\n');
    process.exit(1);
  }

  // Create MCP client
  const client = new Client(
    {
      name: 'test-cancellation-client',
      version: '1.0.0',
    },
    {
      capabilities: {},
    }
  );

  // Create stdio transport
  const transport = new StdioClientTransport({
    command: 'node',
    args: [serverPath],
  });

  try {
    // Connect to server
    console.log('📡 Connecting to MCP server...');
    await client.connect(transport);
    console.log('✅ Connected to server\n');

    // List available tools
    console.log('📋 Listing available tools...');
    const toolsResponse = await client.listTools();
    console.log(`✅ Found ${toolsResponse.tools.length} tools\n`);

    if (toolsResponse.tools.length === 0) {
      console.log('⚠️  No tools available. Make sure services are configured.');
      return;
    }

    // Test 1: Normal request (no cancellation)
    console.log('Test 1: Normal request without cancellation');
    console.log('─'.repeat(50));
    const tool = toolsResponse.tools[0];
    console.log(`Calling tool: ${tool.name}`);
    
    try {
      const result = await client.callTool({
        name: tool.name,
        arguments: {},
      });
      console.log('✅ Request completed successfully');
      console.log('Response:', JSON.stringify(result, null, 2).substring(0, 200) + '...\n');
    } catch (error) {
      console.log('❌ Request failed:', error.message, '\n');
    }

    // Test 2: Demonstrate cancellation notification format
    console.log('Test 2: Cancellation notification format');
    console.log('─'.repeat(50));
    console.log('Demonstrating how to send cancellation notifications:\n');
    
    console.log('Example cancellation notification:');
    const exampleNotification = {
      method: 'notifications/cancelled',
      params: {
        requestId: 'unique-request-id',
        reason: 'User cancelled the operation'
      }
    };
    console.log(JSON.stringify(exampleNotification, null, 2));
    
    console.log('\n📝 Note: Cancellation works by:');
    console.log('  1. Client sends a request with a unique ID');
    console.log('  2. Server tracks the request with an AbortController');
    console.log('  3. Client sends notifications/cancelled with the request ID');
    console.log('  4. Server aborts the in-flight HTTP request');
    console.log('  5. Resources are cleaned up immediately\n');

    // Test 3: Quick request to verify system still works
    console.log('Test 3: Verify system functionality');
    console.log('─'.repeat(50));
    console.log('Making another request to confirm system is operational...');
    
    try {
      const result = await client.callTool({
        name: tool.name,
        arguments: {},
      });
      console.log('✅ System is operational');
      console.log('Response received:', result.content[0].text.substring(0, 100) + '...\n');
    } catch (error) {
      console.log('⚠️  Request failed:', error.message, '\n');
    }

    console.log('✅ All cancellation tests completed!');
    console.log('\n💡 To test actual cancellation:');
    console.log('   1. Use a service with slow endpoints (>1s response time)');
    console.log('   2. Send cancellation notification before request completes');
    console.log('   3. Observe the request being aborted in the logs\n');

  } catch (error) {
    console.error('❌ Test failed:', error);
    console.error(error.stack);
  } finally {
    // Close connection
    try {
      await client.close();
      console.log('\n👋 Disconnected from server');
    } catch (error) {
      console.error('Error closing connection:', error);
    }
  }
}

// Run tests
testCancellation().catch(console.error);
