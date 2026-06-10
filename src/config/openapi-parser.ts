/**
 * OpenAPI/Swagger parser - automatically generate tool definitions from OpenAPI specs
 */

import SwaggerParser from '@apidevtools/swagger-parser';
import { OpenAPIV3, OpenAPIV2 } from 'openapi-types';
import {
  ServiceConfig,
  ToolConfig,
  ParameterConfig,
  HttpMethod,
  AuthConfig,
  CircuitBreakerConfig,
  RateLimitConfig,
} from '../types/config.js';
import { ConfigurationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * OpenAPI parser options
 */
export interface OpenAPIParserOptions {
  serviceName: string;
  baseUrl: string;
  auth?: AuthConfig;
  circuitBreaker?: CircuitBreakerConfig;
  rateLimit?: RateLimitConfig;
  includeOperations?: string[]; // Filter specific operations
  excludeOperations?: string[]; // Exclude specific operations
  includeTags?: string[]; // Filter by tags
  excludeTags?: string[]; // Exclude by tags
}

/**
 * OpenAPI Parser class
 */
export class OpenAPIParser {
  /**
   * Parse OpenAPI specification and generate service configuration
   */
  async parse(
    specPath: string,
    options: OpenAPIParserOptions
  ): Promise<ServiceConfig> {
    try {
      logger.info('Parsing OpenAPI specification', { specPath, service: options.serviceName });

      // Validate and dereference the OpenAPI spec
      const api = await SwaggerParser.validate(specPath);

      // Determine OpenAPI version
      const isV3 = 'openapi' in api && api.openapi.startsWith('3');
      const isV2 = 'swagger' in api && api.swagger.startsWith('2');

      if (!isV3 && !isV2) {
        throw new ConfigurationError('Unsupported OpenAPI/Swagger version');
      }

      logger.debug('OpenAPI spec validated', {
        version: isV3 ? (api as OpenAPIV3.Document).openapi : (api as OpenAPIV2.Document).swagger,
        title: api.info.title,
      });

      // Parse based on version
      const tools = isV3
        ? this.parseOpenAPIv3(api as OpenAPIV3.Document, options)
        : this.parseSwaggerv2(api as OpenAPIV2.Document, options);

      const serviceConfig: ServiceConfig = {
        name: options.serviceName,
        description: api.info.description || api.info.title,
        base_url: options.baseUrl,
        auth: options.auth,
        circuit_breaker: options.circuitBreaker,
        rate_limit: options.rateLimit,
        tools,
      };

      logger.info('OpenAPI spec parsed successfully', {
        service: options.serviceName,
        toolCount: tools.length,
      });

      return serviceConfig;
    } catch (error) {
      if (error instanceof ConfigurationError) {
        throw error;
      }

      if (error instanceof Error) {
        throw new ConfigurationError(
          `Failed to parse OpenAPI spec: ${error.message}`,
          { specPath, error: error.name }
        );
      }

      throw new ConfigurationError('Failed to parse OpenAPI spec', { specPath, error });
    }
  }

  /**
   * Parse OpenAPI 3.x specification
   */
  private parseOpenAPIv3(
    api: OpenAPIV3.Document,
    options: OpenAPIParserOptions
  ): ToolConfig[] {
    const tools: ToolConfig[] = [];

    if (!api.paths) {
      return tools;
    }

    for (const [path, pathItem] of Object.entries(api.paths)) {
      if (!pathItem) continue;

      // Parse each HTTP method
      for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const) {
        const operation = pathItem[method] as OpenAPIV3.OperationObject | undefined;
        if (!operation) continue;

        // Check if operation should be included
        if (!this.shouldIncludeOperation(operation, options)) {
          continue;
        }

        const tool = this.parseOperationV3(path, method, operation);
        if (tool) {
          tools.push(tool);
        }
      }
    }

    return tools;
  }

  /**
   * Parse Swagger 2.0 specification
   */
  private parseSwaggerv2(
    api: OpenAPIV2.Document,
    options: OpenAPIParserOptions
  ): ToolConfig[] {
    const tools: ToolConfig[] = [];

    if (!api.paths) {
      return tools;
    }

    for (const [path, pathItem] of Object.entries(api.paths)) {
      if (!pathItem) continue;

      // Parse each HTTP method
      for (const method of ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const) {
        const operation = pathItem[method] as OpenAPIV2.OperationObject | undefined;
        if (!operation) continue;

        // Check if operation should be included
        if (!this.shouldIncludeOperation(operation, options)) {
          continue;
        }

        const tool = this.parseOperationV2(path, method, operation);
        if (tool) {
          tools.push(tool);
        }
      }
    }

    return tools;
  }

  /**
   * Parse OpenAPI 3.x operation
   */
  private parseOperationV3(
    path: string,
    method: string,
    operation: OpenAPIV3.OperationObject
  ): ToolConfig | null {
    const toolName = operation.operationId || this.generateToolName(method, path);

    const tool: ToolConfig = {
      name: toolName,
      description: operation.summary || operation.description || `${method.toUpperCase()} ${path}`,
      method: method.toUpperCase() as HttpMethod,
      path,
      parameters: [],
    };

    // Parse parameters
    if (operation.parameters) {
      for (const param of operation.parameters) {
        if ('$ref' in param) continue; // Skip refs for now

        const paramConfig = this.parseParameterV3(param);
        if (paramConfig) {
          tool.parameters!.push(paramConfig);
        }
      }
    }

    // Parse request body
    if (operation.requestBody && !('$ref' in operation.requestBody)) {
      const requestBody = operation.requestBody;
      const jsonContent = requestBody.content?.['application/json'];

      if (jsonContent?.schema) {
        const bodyParams = this.parseSchemaToParameters(jsonContent.schema, 'body');
        tool.parameters!.push(...bodyParams);

        tool.request_body = {
          content_type: 'application/json',
        };
      }
    }

    // Parse responses
    const successCodes: number[] = [];
    const errorCodes: number[] = [];

    if (operation.responses) {
      for (const [code, _response] of Object.entries(operation.responses)) {
        const statusCode = parseInt(code);
        if (isNaN(statusCode)) continue;

        if (statusCode >= 200 && statusCode < 300) {
          successCodes.push(statusCode);
        } else if (statusCode >= 400) {
          errorCodes.push(statusCode);
        }
      }
    }

    tool.response = {
      success_codes: successCodes.length > 0 ? successCodes : [200],
      error_codes: errorCodes.length > 0 ? errorCodes : [400, 404, 500],
      transform: 'json',
    };

    return tool;
  }

  /**
   * Parse Swagger 2.0 operation
   */
  private parseOperationV2(
    path: string,
    method: string,
    operation: OpenAPIV2.OperationObject
  ): ToolConfig | null {
    const toolName = operation.operationId || this.generateToolName(method, path);

    const tool: ToolConfig = {
      name: toolName,
      description: operation.summary || operation.description || `${method.toUpperCase()} ${path}`,
      method: method.toUpperCase() as HttpMethod,
      path,
      parameters: [],
    };

    // Parse parameters
    if (operation.parameters) {
      for (const param of operation.parameters) {
        if ('$ref' in param) continue;

        const paramConfig = this.parseParameterV2(param);
        if (paramConfig) {
          tool.parameters!.push(paramConfig);
        }
      }
    }

    // Parse responses
    const successCodes: number[] = [];
    const errorCodes: number[] = [];

    if (operation.responses) {
      for (const [code, _response] of Object.entries(operation.responses)) {
        const statusCode = parseInt(code);
        if (isNaN(statusCode)) continue;

        if (statusCode >= 200 && statusCode < 300) {
          successCodes.push(statusCode);
        } else if (statusCode >= 400) {
          errorCodes.push(statusCode);
        }
      }
    }

    tool.response = {
      success_codes: successCodes.length > 0 ? successCodes : [200],
      error_codes: errorCodes.length > 0 ? errorCodes : [400, 404, 500],
      transform: 'json',
    };

    return tool;
  }

  /**
   * Parse OpenAPI 3.x parameter
   */
  private parseParameterV3(param: OpenAPIV3.ParameterObject): ParameterConfig | null {
    const schema = param.schema as OpenAPIV3.SchemaObject | undefined;
    if (!schema) return null;

    return {
      name: param.name,
      type: this.mapOpenAPIType(schema.type as string),
      required: param.required || false,
      description: param.description || '',
      in: param.in as 'path' | 'query' | 'header',
      validation: this.parseValidation(schema),
    };
  }

  /**
   * Parse Swagger 2.0 parameter
   */
  private parseParameterV2(param: OpenAPIV2.ParameterObject): ParameterConfig | null {
    if ('schema' in param) {
      // Body parameter
      return {
        name: param.name,
        type: 'object',
        required: param.required || false,
        description: param.description || '',
        in: 'body',
      };
    }

    return {
      name: param.name,
      type: this.mapOpenAPIType(param.type),
      required: param.required || false,
      description: param.description || '',
      in: param.in as 'path' | 'query' | 'header',
      validation: this.parseValidation(param),
    };
  }

  /**
   * Parse schema to parameters (for request body)
   */
  private parseSchemaToParameters(
    schema: OpenAPIV3.SchemaObject | OpenAPIV3.ReferenceObject,
    location: 'body' | 'query' = 'body'
  ): ParameterConfig[] {
    if ('$ref' in schema) return [];

    const params: ParameterConfig[] = [];

    if (schema.type === 'object' && schema.properties) {
      for (const [name, propSchema] of Object.entries(schema.properties)) {
        if ('$ref' in propSchema) continue;

        params.push({
          name,
          type: this.mapOpenAPIType(propSchema.type as string),
          required: schema.required?.includes(name) || false,
          description: propSchema.description || '',
          in: location,
          validation: this.parseValidation(propSchema),
        });
      }
    }

    return params;
  }

  /**
   * Parse validation rules from schema
   */
  private parseValidation(schema: any) {
    const validation: any = {};

    if (schema.pattern) validation.pattern = schema.pattern;
    if (schema.minLength !== undefined) validation.min_length = schema.minLength;
    if (schema.maxLength !== undefined) validation.max_length = schema.maxLength;
    if (schema.minimum !== undefined) validation.minimum = schema.minimum;
    if (schema.maximum !== undefined) validation.maximum = schema.maximum;
    if (schema.format) validation.format = schema.format;
    if (schema.enum) validation.enum = schema.enum;

    return Object.keys(validation).length > 0 ? validation : undefined;
  }

  /**
   * Map OpenAPI type to our type system
   */
  private mapOpenAPIType(type: string | undefined): 'string' | 'number' | 'boolean' | 'object' | 'array' {
    switch (type) {
      case 'integer':
      case 'number':
        return 'number';
      case 'boolean':
        return 'boolean';
      case 'array':
        return 'array';
      case 'object':
        return 'object';
      default:
        return 'string';
    }
  }

  /**
   * Generate tool name from method and path
   */
  private generateToolName(method: string, path: string): string {
    // Remove leading slash and replace special chars
    const cleanPath = path
      .replace(/^\//, '')
      .replace(/\{([^}]+)\}/g, 'by_$1')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');

    return `${method.toLowerCase()}_${cleanPath}`;
  }

  /**
   * Check if operation should be included based on filters
   */
  private shouldIncludeOperation(
    operation: OpenAPIV3.OperationObject | OpenAPIV2.OperationObject,
    options: OpenAPIParserOptions
  ): boolean {
    const operationId = operation.operationId;
    const tags = operation.tags || [];

    // Check operation ID filters
    if (options.includeOperations && operationId) {
      if (!options.includeOperations.includes(operationId)) {
        return false;
      }
    }

    if (options.excludeOperations && operationId) {
      if (options.excludeOperations.includes(operationId)) {
        return false;
      }
    }

    // Check tag filters
    if (options.includeTags) {
      if (!tags.some((tag) => options.includeTags!.includes(tag))) {
        return false;
      }
    }

    if (options.excludeTags) {
      if (tags.some((tag) => options.excludeTags!.includes(tag))) {
        return false;
      }
    }

    return true;
  }
}

/**
 * Singleton instance
 */
export const openAPIParser = new OpenAPIParser();
