/**
 * Unified MCP Proxy Server
 *
 * Single entry point that supports official MCP transport types:
 * - stdio: Process-based communication (default)
 * - http: RESTful HTTP API with SSE streaming support
 *
 * Usage:
 *   node dist/server/unified-server.js --transport stdio
 *   node dist/server/unified-server.js --transport http --port 3000
 */

import { config as loadEnv } from 'dotenv';
import { loadConfig } from '../config/loader.js';
import { MCPEngine } from '../core/mcp-engine.js';
import {
  createTransport,
  validateTransportConfig,
  getDefaultTransportConfig,
  TransportConfig,
  TransportType,
  HTTPTransportConfig,
} from '../transport/index.js';
import { logger } from '../utils/logger.js';

// Load environment variables
loadEnv();

/**
 * Parse command line arguments
 */
function parseArgs(): {
  transport: TransportType;
  port?: number;
  host?: string;
  configPath?: string;
  help?: boolean;
} {
  const args = process.argv.slice(2);
  const result: any = {
    transport: 'stdio', // default
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const next = args[i + 1];

    switch (arg) {
      case '--transport':
      case '-t':
        if (next && ['stdio', 'http'].includes(next)) {
          result.transport = next as TransportType;
          i++;
        }
        break;

      case '--port':
      case '-p':
        if (next && !isNaN(parseInt(next))) {
          result.port = parseInt(next);
          i++;
        }
        break;

      case '--host':
      case '-h':
        if (next) {
          result.host = next;
          i++;
        }
        break;

      case '--config':
      case '-c':
        if (next) {
          result.configPath = next;
          i++;
        }
        break;

      case '--help':
        result.help = true;
        break;
    }
  }

  return result;
}

/**
 * Print usage information
 */
function printHelp(): void {
  console.log(`
MCP Proxy Unified Server

Usage:
  node dist/server/unified-server.js [options]

Options:
  -t, --transport <type>    Transport type: stdio, http (default: stdio)
  -p, --port <number>       Port number for HTTP transport (default: 3000)
  -h, --host <address>      Host address for HTTP transport (default: 0.0.0.0)
  -c, --config <path>       Path to configuration file (default: config/services.yaml)
  --help                    Show this help message

Examples:
  # Start with stdio transport (default)
  node dist/server/unified-server.js

  # Start HTTP server on port 3000
  node dist/server/unified-server.js --transport http --port 3000

  # Start HTTP server on custom host and port
  node dist/server/unified-server.js --transport http --host 127.0.0.1 --port 8080

  # Start with custom config
  node dist/server/unified-server.js --transport http --config config/custom.yaml

Environment Variables:
  MCP_SERVER_AUTH_ENABLED  Enable MCP HTTP server auth (true/false)
  MCP_SERVER_AUTH_TYPE     MCP HTTP auth type: bearer, api_key, jwt
  MCP_SERVER_AUTH_TOKEN_ENV  Env var name for Bearer token (default: MCP_AUTH_TOKEN)
  MCP_SERVER_AUTH_KEY_ENV    Env var name for API key (default: MCP_API_KEY)
  MCP_SERVER_AUTH_JWT_SECRET_ENV Env var name for JWT secret (default: JWT_SECRET)
  MCP_AUTH_TOKEN           Authentication token for Bearer auth
  MCP_API_KEY              API key for API key auth
  JWT_SECRET               Secret for JWT authentication
  LOG_LEVEL                Logging level (debug, info, warn, error)

Transport Types:
  stdio      - Process-based communication via stdin/stdout
               Best for: Desktop apps, CLI tools, local development
               Latency: <1ms
               Protocol: JSON-RPC over stdio

  http       - RESTful HTTP API with SSE streaming support
               Best for: Web apps, public APIs, integrations
               Latency: ~20ms
               Protocol: JSON-RPC over HTTP + SSE for notifications
`);
}

/**
 * Create MCP server auth config from environment variables
 */
function getEnvBasedServerAuthConfig(): HTTPTransportConfig['options']['auth'] | undefined {
  if (process.env.MCP_SERVER_AUTH_ENABLED !== 'true') {
    return undefined;
  }

  const authType = process.env.MCP_SERVER_AUTH_TYPE as 'bearer' | 'api_key' | 'jwt' | undefined;
  if (!authType || !['bearer', 'api_key', 'jwt'].includes(authType)) {
    throw new Error(
      'MCP_SERVER_AUTH_TYPE must be one of: bearer, api_key, jwt when MCP_SERVER_AUTH_ENABLED=true'
    );
  }

  const authConfig: NonNullable<HTTPTransportConfig['options']['auth']> = {
    enabled: true,
    type: authType,
  };

  if (authType === 'bearer') {
    authConfig.token_env = process.env.MCP_SERVER_AUTH_TOKEN_ENV || 'MCP_AUTH_TOKEN';
    if (!process.env[authConfig.token_env]) {
      throw new Error(
        `Missing required environment variable for bearer auth: ${authConfig.token_env}`
      );
    }
  }

  if (authType === 'api_key') {
    authConfig.key_env = process.env.MCP_SERVER_AUTH_KEY_ENV || 'MCP_API_KEY';
    if (!process.env[authConfig.key_env]) {
      throw new Error(
        `Missing required environment variable for API key auth: ${authConfig.key_env}`
      );
    }
  }

  if (authType === 'jwt') {
    authConfig.jwt_secret_env = process.env.MCP_SERVER_AUTH_JWT_SECRET_ENV || 'JWT_SECRET';
    if (!process.env[authConfig.jwt_secret_env]) {
      throw new Error(
        `Missing required environment variable for JWT auth: ${authConfig.jwt_secret_env}`
      );
    }
  }

  return authConfig;
}

/**
 * Create transport configuration from CLI args and defaults
 */
function createTransportConfig(
  args: ReturnType<typeof parseArgs>
): TransportConfig {
  const defaultConfig = getDefaultTransportConfig(args.transport);

  if (args.transport === 'stdio') {
    return defaultConfig;
  }

  const httpDefaultConfig = defaultConfig as HTTPTransportConfig;
  const config: HTTPTransportConfig = {
    ...httpDefaultConfig,
    options: {
      ...httpDefaultConfig.options,
    },
  };

  if (args.port) {
    config.options.port = args.port;
  }
  if (args.host) {
    config.options.host = args.host;
  }

  const authConfig = getEnvBasedServerAuthConfig();
  if (authConfig) {
    config.options.auth = authConfig;
  }

  return config;
}

/**
 * Main server startup function
 */
async function startServer(): Promise<void> {
  try {
    // Parse command line arguments
    const args = parseArgs();

    // Show help if requested
    if (args.help) {
      printHelp();
      process.exit(0);
    }

    logger.info('Starting MCP Proxy Unified Server', {
      transport: args.transport,
      port: args.port,
      host: args.host,
    });

    // Load configuration
    const configPath = args.configPath || 'config/services.yaml';
    logger.info('Loading configuration', { path: configPath });
    const config = await loadConfig(configPath);

    // Create MCP Engine (initialization happens in constructor)
    logger.info('Creating MCP Engine');
    const engine = new MCPEngine(config);

    // Create transport configuration
    const transportConfig = createTransportConfig(args);
    logger.info('Transport configuration', { config: transportConfig });

    // Validate transport configuration
    validateTransportConfig(transportConfig);

    // Create transport (pass engine for HTTP per-session server creation)
    logger.info('Creating transport', { type: args.transport });
    const transport = createTransport(transportConfig, engine);

    // Setup event handlers
    transport.setEventHandlers({
      onConnect: (metadata) => {
        logger.info('Transport connected', { metadata });
      },
      onDisconnect: (reason) => {
        logger.info('Transport disconnected', { reason });
      },
      onError: (error) => {
        logger.error('Transport error', { error });
      },
      onRequest: (info) => {
        logger.debug('Transport request', { info });
      },
    });

    // Initialize transport
    logger.info('Initializing transport');
    await transport.initialize();

    // Connect transport to MCP server
    logger.info('Connecting transport to MCP server');
    await transport.connect(engine.getServer());

    // Start transport
    logger.info('Starting transport');
    await transport.start();

    // Log startup success
    const transportInfo = transport.getTransportInfo();
    logger.info('MCP Proxy server started successfully', {
      transport: args.transport,
      info: transportInfo,
      stats: transport.getStats(),
    });

    // Print connection information
    printConnectionInfo(args.transport, transportInfo);

    // Setup graceful shutdown
    setupGracefulShutdown(transport, engine);
  } catch (error) {
    logger.error('Failed to start server', { error });
    process.exit(1);
  }
}

/**
 * Print connection information based on transport type.
 * In stdio mode, all output goes to stderr to keep stdout clean for JSON-RPC.
 */
function printConnectionInfo(
  transportType: TransportType,
  info: Record<string, unknown>
): void {
  // In stdio mode, stdout is the JSON-RPC channel — use stderr for human-readable output
  const print = transportType === 'stdio'
    ? (msg: string) => process.stderr.write(msg + '\n')
    : (msg: string) => console.log(msg);

  print('\n' + '='.repeat(60));
  print('MCP Proxy Server Ready');
  print('='.repeat(60));
  print(`Transport: ${transportType}`);

  switch (transportType) {
    case 'stdio':
      print('Mode: Process communication via stdin/stdout');
      print('Usage: Connect via MCP client (e.g., Claude Desktop, LangChain)');
      break;

    case 'http':
      print(`URL: http://${info.host}:${info.port}${info.path}`);
      print(`Health: http://${info.host}:${info.port}${info.path}/health`);
      print(`Tools: http://${info.host}:${info.port}${info.path}/tools`);
      print('\nTest with curl:');
      print(`  curl http://${info.host}:${info.port}${info.path}/health`);
      print('\nSSE streaming available at:');
      print(`  GET http://${info.host}:${info.port}${info.path} (for EventSource)`);
      break;
  }

  print('='.repeat(60) + '\n');
}

/**
 * Setup graceful shutdown handlers
 */
function setupGracefulShutdown(transport: any, engine: MCPEngine): void {
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully`);

    try {
      // Stop transport
      logger.info('Stopping transport');
      await transport.stop();

      // Cleanup engine
      logger.info('Cleaning up engine');
      await engine.cleanup();

      logger.info('Shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown', { error });
      process.exit(1);
    }
  };

  // Handle termination signals
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Handle uncaught errors
  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', { error });
    shutdown('uncaughtException');
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', { reason });
    shutdown('unhandledRejection');
  });
}

// Start the server
if (import.meta.url === `file://${process.argv[1]}`) {
  startServer().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

export { startServer, parseArgs, createTransportConfig };
