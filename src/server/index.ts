/**
 * MCP Proxy Server - Main entry point (Refactored)
 *
 * Now uses the transport-agnostic architecture:
 * - MCPEngine for core protocol logic
 * - StdioTransport for stdio communication
 * - Maintains backward compatibility
 */

import { config as loadEnv } from 'dotenv';
import { loadConfig } from '../config/loader.js';
import { createMCPEngine } from '../core/mcp-engine.js';
import { createStdioTransport } from '../transport/stdio-transport.js';
import { HealthChecker } from '../monitoring/health.js';
import { MonitoringServer } from '../monitoring/http-server.js';
import { logger } from '../utils/logger.js';

// Load environment variables
loadEnv();

/**
 * Main function
 */
async function main() {
  try {
    // Get config file path from command line or use default
    const configPath = process.argv[2] || './config/services.yaml';

    logger.info('Starting MCP Proxy Server (New Architecture)', { configPath });

    // Load configuration
    const config = await loadConfig(configPath);

    // Create core engine (transport-agnostic)
    const engine = createMCPEngine(config);
    logger.info('MCP Engine created', engine.getStats());

    // Create stdio transport (default for backward compatibility)
    const transport = createStdioTransport(
      config.settings?.transport?.stdio
    );

    // Initialize and connect transport
    await transport.initialize();
    await transport.connect(engine.getServer());
    await transport.start();

    logger.info('stdio transport connected and ready', {
      state: transport.state,
      metadata: transport.metadata,
    });

    // Setup monitoring if enabled
    let monitoringServer: MonitoringServer | undefined;
    if (config.settings?.metrics_enabled === true) {
      const healthChecker = new HealthChecker(config, engine.getRestClients());
      const port = config.settings?.health_check_port || 8080;
      monitoringServer = new MonitoringServer(healthChecker, port);
      
      try {
        await monitoringServer.start();
        logger.info('Monitoring server started', { port });
      } catch (error) {
        logger.warn('Failed to start monitoring server, continuing without it', { error });
      }
    }

    // Handle graceful shutdown
    const shutdown = async () => {
      logger.info('Shutting down gracefully...');
      
      try {
        // Stop transport
        await transport.stop();
        logger.info('Transport stopped');
        
        // Stop monitoring server
        if (monitoringServer) {
          await monitoringServer.stop();
          logger.info('Monitoring server stopped');
        }
        
        // Cleanup engine
        await engine.cleanup();
        logger.info('Engine cleaned up');
        
        logger.info('Shutdown complete');
        process.exit(0);
      } catch (error) {
        logger.error('Error during shutdown', { error });
        process.exit(1);
      }
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    logger.info('MCP Proxy Server is running', {
      transport: transport.type,
      state: transport.state,
      services: engine.getStats().services,
      tools: engine.getStats().tools,
    });
  } catch (error) {
    logger.error('Failed to start server', { error });
    process.exit(1);
  }
}

// Run main function
main().catch((error) => {
  logger.error('Unhandled error', { error });
  process.exit(1);
});
