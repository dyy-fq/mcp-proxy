/**
 * MCP Server implementation with dynamic tool registration
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { ProxyConfig } from '../types/config.js';
import { toolRegistry } from './tool-registry.js';
import { authManager } from '../auth/manager.js';
import { accessController } from '../middleware/access-control.js';
import { createRateLimiter, RateLimiter } from '../middleware/rate-limiter.js';
import { requestValidator } from '../middleware/validator.js';
import { createRestClient, RestClient } from '../rest/client.js';
import { responseTransformer } from '../rest/transformer.js';
import { logger, logRequest, logResponse, logError } from '../utils/logger.js';
import { toProxyError } from '../utils/errors.js';
import { HealthChecker } from '../monitoring/health.js';
import { MonitoringServer } from '../monitoring/http-server.js';
import { metricsCollector } from '../monitoring/metrics.js';

/**
 * MCP Proxy Server class
 */
export class MCPProxyServer {
  private server: Server;
  private config: ProxyConfig;
  private rateLimiter: RateLimiter;
  private restClients: Map<string, RestClient> = new Map();
  private healthChecker?: HealthChecker;
  private monitoringServer?: MonitoringServer;

  constructor(config: ProxyConfig) {
    this.config = config;

    // Initialize rate limiter
    this.rateLimiter = createRateLimiter(
      config.settings?.redis
        ? {
            redis: config.settings.redis,
          }
        : undefined
    );

    // Create MCP server
    this.server = new Server(
      {
        name: 'mcp-proxy',
        version: config.version,
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    // Register services and tools
    toolRegistry.registerServices(config.services);

    // Create REST clients for each service
    for (const service of config.services) {
      this.restClients.set(service.name, createRestClient(service));
    }

    // Setup health checker
    this.healthChecker = new HealthChecker(config, this.restClients);

    // Setup monitoring server if metrics are enabled
    if (config.settings?.metrics_enabled === true) {
      const port = config.settings?.health_check_port || 8080;
      this.monitoringServer = new MonitoringServer(this.healthChecker, port);
    }

    // Setup handlers
    this.setupHandlers();

    logger.info('MCP Proxy Server initialized', {
      version: config.version,
      services: config.services.length,
      tools: toolRegistry.getToolCount(),
      metricsEnabled: config.settings?.metrics_enabled === true,
    });
  }

  /**
   * Setup MCP protocol handlers
   */
  private setupHandlers(): void {
    // List tools handler
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      logger.debug('Listing tools');

      const tools = toolRegistry.toMCPToolDefinitions();

      return { tools };
    });

    // Call tool handler
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const requestId = this.generateRequestId();
      const startTime = Date.now();

      try {
        const toolName = request.params.name;
        const args = (request.params.arguments || {}) as Record<string, unknown>;

        logRequest(requestId, 'CALL_TOOL', toolName, args);

        // Get tool from registry
        const registeredTool = toolRegistry.getTool(toolName);
        const { service, tool } = registeredTool;

        // Extract user context from request metadata
        const userContext = accessController.createUserContext(
          request.params._meta as Record<string, unknown> | undefined
        );

        // Check access control
        const effectiveAccessControl = tool.access_control || service.access_control;
        if (effectiveAccessControl) {
          accessController.assertAccess(userContext, effectiveAccessControl, service.name, tool.name);
        }

        // Check rate limit
        const effectiveRateLimit = tool.rate_limit || service.rate_limit;
        if (effectiveRateLimit?.enabled) {
          const userId = userContext?.id || 'anonymous';
          await this.rateLimiter.assertLimit(service.name, userId, effectiveRateLimit);
        }

        // Validate parameters
        if (tool.parameters) {
          requestValidator.assertValid(args, tool.parameters);
        }

        // Get authentication headers
        let authHeaders = {};
        if (service.auth) {
          authHeaders = await authManager.authenticate(service.auth);
        }

        // Build request body if needed
        let requestBody: unknown = undefined;
        if (tool.request_body) {
          requestBody = this.buildRequestBody(tool.request_body.template, args);
        }

        // Get REST client
        const restClient = this.restClients.get(service.name);
        if (!restClient) {
          throw new Error(`REST client not found for service: ${service.name}`);
        }

        // Make REST request
        const response = await restClient.request(
          {
            method: tool.method,
            path: tool.path,
            params: args,
            body: requestBody,
            timeout: tool.timeout,
          },
          authHeaders
        );

        // Transform response
        const transformedData = responseTransformer.transform(response, tool.response);

        const duration = Date.now() - startTime;
        logResponse(requestId, response.status, duration);

        // Record metrics
        metricsCollector.recordRequest(service.name, tool.name, 'success');
        metricsCollector.recordRequestDuration(service.name, tool.name, duration / 1000);
        metricsCollector.recordToolExecution(service.name, tool.name, 'success');
        metricsCollector.recordToolExecutionDuration(service.name, tool.name, duration / 1000);

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(transformedData, null, 2),
            },
          ],
        };
      } catch (error) {
        const duration = Date.now() - startTime;
        const proxyError = toProxyError(error);

        logError(requestId, proxyError, {
          tool: request.params.name,
          duration,
        });

        // Record error metrics
        const toolName = request.params.name;
        const parts = toolName.split('.');
        if (parts.length === 2) {
          metricsCollector.recordRequest(parts[0], parts[1], 'error');
          metricsCollector.recordRequestError(parts[0], parts[1], proxyError.code);
          metricsCollector.recordToolExecution(parts[0], parts[1], 'error');
        }

        // Return error in MCP format
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: {
                    message: proxyError.message,
                    code: proxyError.code,
                    details: proxyError.details,
                  },
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        };
      }
    });
  }

  /**
   * Build request body from template
   */
  private buildRequestBody(template: string | undefined, args: Record<string, unknown>): unknown {
    if (!template) {
      return args;
    }

    // Replace template variables
    let body = template;

    // Replace {{param}} with actual values
    for (const [key, value] of Object.entries(args)) {
      const placeholder = `{{${key}}}`;
      body = body.replace(new RegExp(placeholder, 'g'), String(value));
    }

    // Replace special variables
    body = body.replace(/\{\{\$timestamp\}\}/g, new Date().toISOString());
    body = body.replace(/\{\{\$date\}\}/g, new Date().toISOString().split('T')[0]);

    // Parse as JSON
    try {
      return JSON.parse(body);
    } catch {
      return body;
    }
  }

  /**
   * Generate unique request ID
   */
  private generateRequestId(): string {
    return `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Start the server
   */
  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);

    // Start monitoring server
    if (this.monitoringServer) {
      try {
        await this.monitoringServer.start();
      } catch (error) {
        logger.warn('Failed to start monitoring server, continuing without it', { error });
        this.monitoringServer = undefined;
      }
    }

    logger.info('MCP Proxy Server started', {
      transport: 'stdio',
      services: this.config.services.length,
      tools: toolRegistry.getToolCount(),
      monitoringPort: this.monitoringServer?.getPort(),
    });
  }

  /**
   * Stop the server
   */
  async stop(): Promise<void> {
    await this.server.close();
    await this.rateLimiter.close();

    // Stop monitoring server
    if (this.monitoringServer) {
      await this.monitoringServer.stop();
    }

    logger.info('MCP Proxy Server stopped');
  }

  /**
   * Get server statistics
   */
  getStats() {
    return {
      services: toolRegistry.getServiceCount(),
      tools: toolRegistry.getToolCount(),
      circuitBreakers: Array.from(this.restClients.entries()).map(([name, client]) => ({
        service: name,
        state: client.getCircuitBreakerState(),
        stats: client.getCircuitBreakerStats(),
      })),
    };
  }
}

/**
 * Create and start MCP Proxy Server
 */
export async function createMCPProxyServer(config: ProxyConfig): Promise<MCPProxyServer> {
  const server = new MCPProxyServer(config);
  await server.start();
  return server;
}
