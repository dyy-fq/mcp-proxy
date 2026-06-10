/**
 * MCP Engine - Transport-agnostic MCP protocol implementation
 * 
 * This is the core engine that handles all MCP protocol logic independent of the transport layer.
 * It can work with any transport (stdio, SSE, HTTP, WebSocket) through the ITransport interface.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  CancelledNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { ProxyConfig } from '../types/config.js';
import { toolRegistry } from '../server/tool-registry.js';
import { authManager } from '../auth/manager.js';
import { accessController } from '../middleware/access-control.js';
import { createRateLimiter, RateLimiter } from '../middleware/rate-limiter.js';
import { requestValidator } from '../middleware/validator.js';
import { createRestClient, RestClient } from '../rest/client.js';
import { responseTransformer } from '../rest/transformer.js';
import { logger, logRequest, logResponse, logError } from '../utils/logger.js';
import { toProxyError } from '../utils/errors.js';
import { metricsCollector } from '../monitoring/metrics.js';

/**
 * Core MCP Engine class
 * Contains all MCP protocol logic independent of transport
 */
export class MCPEngine {
  private server: Server;
  private config: ProxyConfig;
  private rateLimiter: RateLimiter;
  private restClients: Map<string, RestClient> = new Map();
  private requestCounter: number = 0;
  private activeRequests: Map<string | number, AbortController> = new Map();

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

    // Setup handlers
    this.setupHandlers();

    logger.info('MCP Engine initialized', {
      version: config.version,
      services: config.services.length,
      tools: toolRegistry.getToolCount(),
    });
  }

  /**
   * Get the MCP server instance
   * Used by transports to connect
   */
  getServer(): Server {
    return this.server;
  }

  /**
   * Get REST clients
   * Used by health checker and monitoring
   */
  getRestClients(): Map<string, RestClient> {
    return this.restClients;
  }

  /**
   * Get configuration
   */
  getConfig(): ProxyConfig {
    return this.config;
  }

  /**
   * Create a new Server instance with the same handlers.
   * Used by HTTP transport to create per-session servers.
   */
  createServer(): Server {
    const server = new Server(
      { name: 'mcp-proxy', version: this.config.version },
      { capabilities: { tools: {} } }
    );
    this.setupHandlers(server);
    return server;
  }

  /**
   * Setup MCP protocol handlers on the given server instance
   */
  private setupHandlers(server?: Server): void {
    const target = server || this.server;

    // List tools handler
    target.setRequestHandler(ListToolsRequestSchema, async () => {
      logger.debug('Listing tools');

      const tools = toolRegistry.toMCPToolDefinitions();

      // Record metrics
      metricsCollector.recordRequest('system', 'list_tools', 'success');

      return { tools };
    });

    // Call tool handler
    target.setRequestHandler(CallToolRequestSchema, async (request) => {
      return this.handleToolCall(request);
    });

    // Cancellation notification handler
    target.setNotificationHandler(CancelledNotificationSchema, async (notification) => {
      this.handleCancellation(notification);
    });
  }

  /**
   * Handle cancellation notification
   */
  private handleCancellation(notification: any): void {
    const requestId = notification.params.requestId;
    const reason = notification.params.reason || 'Client requested cancellation';

    logger.info('Cancellation requested', { requestId, reason });

    const abortController = this.activeRequests.get(requestId);
    if (abortController) {
      abortController.abort();
      this.activeRequests.delete(requestId);
      logger.debug('Request cancelled', { requestId });
    } else {
      logger.debug('No active request found for cancellation', { requestId });
    }
  }

  /**
   * Handle tool call request
   * This is the main request processing pipeline
   */
  private async handleToolCall(request: any) {
    const requestId = request.id || this.generateRequestId();
    const startTime = Date.now();

    // Create abort controller for this request
    const abortController = new AbortController();
    this.activeRequests.set(requestId, abortController);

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

      // Make REST request with cancellation support
      const response = await restClient.request(
        {
          method: tool.method,
          path: tool.path,
          params: args,
          body: requestBody,
          timeout: tool.timeout,
          signal: abortController.signal,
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

      // Clean up abort controller
      this.activeRequests.delete(requestId);

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(transformedData, null, 2),
          },
        ],
      };
    } catch (error) {
      // Clean up abort controller
      this.activeRequests.delete(requestId);

      // Check if error is due to cancellation
      if (error instanceof Error && error.message === 'Request cancelled') {
        logger.info('Request was cancelled', { requestId });
        
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: {
                    message: 'Request was cancelled',
                    code: 'REQUEST_CANCELLED',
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

    // Replace {{param}} with actual values (JSON-escaped to prevent injection)
    for (const [key, value] of Object.entries(args)) {
      const placeholder = `{{${key}}}`;
      const escaped = JSON.stringify(String(value)).slice(1, -1);
      body = body.replaceAll(placeholder, escaped);
    }

    // Replace special variables
    body = body.replaceAll('{{$timestamp}}', new Date().toISOString());
    body = body.replaceAll('{{$date}}', new Date().toISOString().split('T')[0]);
    body = body.replaceAll('{{$uuid}}', crypto.randomUUID());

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
    this.requestCounter++;
    return `req_${Date.now()}_${this.requestCounter}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Get engine statistics
   */
  getStats() {
    return {
      services: this.config.services.length,
      tools: toolRegistry.getToolCount(),
      requestsProcessed: this.requestCounter,
      restClients: this.restClients.size,
    };
  }

  /**
   * Cleanup resources
   */
  async cleanup(): Promise<void> {
    logger.info('Cleaning up MCP Engine');
    
    // Cancel all active requests
    for (const [requestId, abortController] of this.activeRequests) {
      try {
        logger.debug('Cancelling active request', { requestId });
        abortController.abort();
      } catch (error) {
        logger.error('Error cancelling request', { requestId, error });
      }
    }
    this.activeRequests.clear();
    
    // Close REST clients
    for (const [serviceName, _client] of this.restClients) {
      try {
        // REST clients don't have explicit close, but we can clear the map
        logger.debug('Cleaning up REST client', { service: serviceName });
      } catch (error) {
        logger.error('Error cleaning up REST client', { service: serviceName, error });
      }
    }
    
    this.restClients.clear();
    
    logger.info('MCP Engine cleanup complete');
  }
}

/**
 * Factory function to create MCPEngine
 */
export function createMCPEngine(config: ProxyConfig): MCPEngine {
  return new MCPEngine(config);
}
