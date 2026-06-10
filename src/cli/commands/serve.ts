/**
 * Serve command - Start the MCP Proxy server
 */

import { config as loadEnv } from 'dotenv';
import { loadConfig } from '../../config/loader.js';
import { createMCPProxyServer } from '../../server/mcp-server.js';

interface ServeOptions {
  config: string;
  port: string;
}

export async function serveCommand(options: ServeOptions) {
  try {
    // Load environment variables
    loadEnv();

    console.log('🚀 Starting MCP Proxy Server...\n');
    console.log(`📄 Config: ${options.config}`);
    console.log(`🔌 Port: ${options.port}\n`);

    // Load configuration
    const config = await loadConfig(options.config);

    console.log('✅ Configuration loaded successfully');
    console.log(`   Services: ${config.services.length}`);
    console.log(`   Tools: ${config.services.reduce((sum, s) => sum + s.tools.length, 0)}\n`);

    // Create and start server
    const server = await createMCPProxyServer(config);

    console.log('✨ MCP Proxy Server is running!\n');
    console.log('Services:');
    for (const service of config.services) {
      console.log(`  • ${service.name} (${service.tools.length} tools)`);
    }

    console.log('\n📝 Logs are being written to ./logs/\n');
    console.log('Press Ctrl+C to stop the server\n');

    // Handle graceful shutdown
    const shutdown = async () => {
      console.log('\n\n🛑 Shutting down gracefully...');
      await server.stop();
      console.log('✅ Server stopped');
      process.exit(0);
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error('\n❌ Failed to start server:');
    if (error instanceof Error) {
      console.error(`   ${error.message}`);
    } else {
      console.error('   Unknown error:', error);
    }
    process.exit(1);
  }
}
