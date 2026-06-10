/**
 * Tool registry - manages dynamic tool registration from services
 */

import { ServiceConfig, ToolConfig } from '../types/config.js';
import { ToolNotFoundError, ServiceNotFoundError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Registered tool information
 */
export interface RegisteredTool {
  service: ServiceConfig;
  tool: ToolConfig;
  fullName: string; // service_name.tool_name
}

/**
 * Tool registry class
 */
export class ToolRegistry {
  private tools: Map<string, RegisteredTool> = new Map();
  private services: Map<string, ServiceConfig> = new Map();

  /**
   * Register a service and all its tools
   */
  registerService(service: ServiceConfig): void {
    // Store service
    this.services.set(service.name, service);

    // Register all tools
    for (const tool of service.tools) {
      const fullName = `${service.name}.${tool.name}`;

      this.tools.set(fullName, {
        service,
        tool,
        fullName,
      });

      logger.debug('Tool registered', {
        service: service.name,
        tool: tool.name,
        fullName,
      });
    }

    logger.info('Service registered', {
      service: service.name,
      toolCount: service.tools.length,
    });
  }

  /**
   * Register multiple services
   */
  registerServices(services: ServiceConfig[]): void {
    for (const service of services) {
      this.registerService(service);
    }

    logger.info('All services registered', {
      serviceCount: services.length,
      toolCount: this.tools.size,
    });
  }

  /**
   * Get a registered tool by full name
   */
  getTool(fullName: string): RegisteredTool {
    const tool = this.tools.get(fullName);

    if (!tool) {
      throw new ToolNotFoundError(fullName);
    }

    return tool;
  }

  /**
   * Get a service by name
   */
  getService(serviceName: string): ServiceConfig {
    const service = this.services.get(serviceName);

    if (!service) {
      throw new ServiceNotFoundError(serviceName);
    }

    return service;
  }

  /**
   * Get all registered tools
   */
  getAllTools(): RegisteredTool[] {
    return Array.from(this.tools.values());
  }

  /**
   * Get all registered services
   */
  getAllServices(): ServiceConfig[] {
    return Array.from(this.services.values());
  }

  /**
   * Get tools for a specific service
   */
  getServiceTools(serviceName: string): RegisteredTool[] {
    return this.getAllTools().filter((t) => t.service.name === serviceName);
  }

  /**
   * Check if a tool exists
   */
  hasTool(fullName: string): boolean {
    return this.tools.has(fullName);
  }

  /**
   * Check if a service exists
   */
  hasService(serviceName: string): boolean {
    return this.services.has(serviceName);
  }

  /**
   * Get tool count
   */
  getToolCount(): number {
    return this.tools.size;
  }

  /**
   * Get service count
   */
  getServiceCount(): number {
    return this.services.size;
  }

  /**
   * Clear all registrations
   */
  clear(): void {
    this.tools.clear();
    this.services.clear();
    logger.info('Tool registry cleared');
  }

  /**
   * Get tool names for MCP protocol
   */
  getToolNames(): string[] {
    return Array.from(this.tools.keys());
  }

  /**
   * Convert tool config to MCP tool definition
   */
  toMCPToolDefinition(registeredTool: RegisteredTool) {
    const { tool, service } = registeredTool;

    // Build parameters schema
    const parameters: Record<string, unknown> = {
      type: 'object',
      properties: {},
      required: [] as string[],
    };

    if (tool.parameters) {
      for (const param of tool.parameters) {
        const paramSchema: Record<string, unknown> = {
          type: param.type,
          description: param.description,
        };

        // Add validation rules to schema
        if (param.validation) {
          if (param.validation.minimum !== undefined) {
            paramSchema.minimum = param.validation.minimum;
          }
          if (param.validation.maximum !== undefined) {
            paramSchema.maximum = param.validation.maximum;
          }
          if (param.validation.min_length !== undefined) {
            paramSchema.minLength = param.validation.min_length;
          }
          if (param.validation.max_length !== undefined) {
            paramSchema.maxLength = param.validation.max_length;
          }
          if (param.validation.pattern) {
            paramSchema.pattern = param.validation.pattern;
          }
          if (param.validation.enum) {
            paramSchema.enum = param.validation.enum;
          }
          if (param.validation.format) {
            paramSchema.format = param.validation.format;
          }
        }

        (parameters.properties as Record<string, unknown>)[param.name] = paramSchema;

        if (param.required) {
          (parameters.required as string[]).push(param.name);
        }
      }
    }

    return {
      name: registeredTool.fullName,
      description: `${tool.description} (Service: ${service.name})`,
      inputSchema: parameters,
    };
  }

  /**
   * Get all tools as MCP tool definitions
   */
  toMCPToolDefinitions() {
    return this.getAllTools().map((tool) => this.toMCPToolDefinition(tool));
  }
}

/**
 * Singleton instance
 */
export const toolRegistry = new ToolRegistry();
