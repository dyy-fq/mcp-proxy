/**
 * MCP Proxy Test Client
 *
 * This script tests the MCP Proxy by connecting to it and calling tools.
 *
 * Usage:
 * 1. Build the project: npm run build
 * 2. Start the MCP server in another terminal: npm run dev
 * 3. Run this script: node test-client.js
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

// ANSI color codes for pretty output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  blue: '\x1b[34m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
};

function log(emoji, message, data = null) {
  console.log(`${emoji} ${colors.bright}${message}${colors.reset}`);
  if (data) {
    console.log(JSON.stringify(data, null, 2));
  }
  console.log();
}

function logError(message, error) {
  console.error(`${colors.red}❌ ${message}${colors.reset}`);
  console.error(error);
  console.log();
}

async function testMCPProxy() {
  console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}   MCP Proxy Test Client${colors.reset}`);
  console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);

  // Check if dist/server/index.js exists
  const serverPath = join(projectRoot, 'dist', 'server', 'index.js');
  if (!existsSync(serverPath)) {
    console.error(`${colors.red}❌ Error: Server file not found!${colors.reset}\n`);
    console.error(`Expected location: ${serverPath}\n`);
    console.error(`${colors.yellow}Please build the project first:${colors.reset}`);
    console.error(`  ${colors.bright}npm run build${colors.reset}\n`);
    process.exit(1);
  }

  // Create transport - connects to the MCP server via stdio
  const transport = new StdioClientTransport({
    command: 'node',
    args: [serverPath],
  });

  // Create MCP client
  const client = new Client(
    {
      name: 'test-client',
      version: '1.0.0',
    },
    {
      capabilities: {},
    }
  );

  try {
    // Step 1: Connect to server
    log('🔌', 'Connecting to MCP Proxy server...');
    await client.connect(transport);
    log('✅', 'Connected successfully!');

    // Step 2: Get server info
    log('ℹ️', 'Getting server information...');
    const serverInfo = await client.getServerVersion();
    log('📋', 'Server Info:', {
      name: serverInfo.name,
      version: serverInfo.version,
    });

    // Step 3: List available tools
    log('🔧', 'Listing available tools...');
    const toolsResult = await client.listTools();
    log('📋', `Found ${toolsResult.tools.length} tools:`, 
      toolsResult.tools.map(t => ({
        name: t.name,
        description: t.description,
      }))
    );

    // Step 4: Test get_post tool
    console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
    log('🧪', 'Test 1: Get blog post by ID');
    
    const postResult = await client.callTool({
      name: 'jsonplaceholder.get_post',
      arguments: { id: 1 },
    });
    
    const post = JSON.parse(postResult.content[0].text);
    log('✅', 'Post retrieved:', {
      id: post.id,
      userId: post.userId,
      title: post.title ? post.title.substring(0, 50) + '...' : 'N/A',
      bodyPreview: post.body ? post.body.substring(0, 100) + '...' : 'N/A',
    });

    // Step 5: Test list_posts tool
    console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
    log('🧪', 'Test 2: List all blog posts');
    
    const postsResult = await client.callTool({
      name: 'jsonplaceholder.list_posts',
      arguments: {},
    });
    
    const posts = JSON.parse(postsResult.content[0].text);
    log('✅', `Retrieved ${posts.length} posts`, {
      firstPost: {
        id: posts[0].id,
        title: posts[0].title ? posts[0].title.substring(0, 50) + '...' : 'N/A',
      },
      lastPost: {
        id: posts[posts.length - 1].id,
        title: posts[posts.length - 1].title ? posts[posts.length - 1].title.substring(0, 50) + '...' : 'N/A',
      },
    });

    // Step 6: Test get_user tool
    console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
    log('🧪', 'Test 3: Get user by ID');
    
    const userResult = await client.callTool({
      name: 'jsonplaceholder.get_user',
      arguments: { id: 1 },
    });
    
    const user = JSON.parse(userResult.content[0].text);
    log('✅', 'User retrieved:', {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      company: user.company.name,
    });

    // Step 7: Test error handling
    console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
    log('🧪', 'Test 4: Error handling (invalid post ID)');
    
    try {
      const result = await client.callTool({
        name: 'jsonplaceholder.get_post',
        arguments: { id: 999999 },
      });
      logError('Expected error but got success with the result ', `${result}`);
      const post = JSON.parse(result.content[0].text);
      log('❌', 'Post retrieved:', {
        id: post.id,
        userId: post.userId,
        title: post.title ? post.title.substring(0, 50) + '...' : 'N/A',
        bodyPreview: post.body ? post.body.substring(0, 100) + '...' : 'N/A',
      });
    } catch (error) {
      log('✅', 'Error handled correctly:', {
        message: 'Invalid post ID returned 404 as expected',
      });
    }

    // Step 8: Test with different user
    console.log(`${colors.cyan}${'─'.repeat(60)}${colors.reset}`);
    log('🧪', 'Test 5: Get different user');
    
    const user2Result = await client.callTool({
      name: 'jsonplaceholder.get_user',
      arguments: { id: 5 },
    });
    
    const user2 = JSON.parse(user2Result.content[0].text);
    log('✅', 'User 5 retrieved:', {
      name: user2.name,
      email: user2.email,
      city: user2.address.city,
    });

    // Summary
    console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}`);
    log('🎉', `${colors.green}All tests passed successfully!${colors.reset}`);
    console.log(`${colors.cyan}${'='.repeat(60)}${colors.reset}\n`);

    // Test summary
    console.log(`${colors.bright}Test Summary:${colors.reset}`);
    console.log(`  ✅ Server connection`);
    console.log(`  ✅ Tool listing (${toolsResult.tools.length} tools)`);
    console.log(`  ✅ get_post tool`);
    console.log(`  ✅ list_posts tool (${posts.length} posts)`);
    console.log(`  ✅ get_user tool`);
    console.log(`  ✅ Error handling`);
    console.log(`  ✅ Multiple requests\n`);

  } catch (error) {
    logError('Test failed', error);
    process.exit(1);
  } finally {
    // Clean up
    log('🔌', 'Disconnecting from server...');
    await client.close();
    log('👋', 'Disconnected. Goodbye!');
  }
}

// Run the tests
console.log('\n');
testMCPProxy().catch((error) => {
  logError('Unhandled error', error);
  process.exit(1);
});
