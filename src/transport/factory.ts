/**
 * Transport Factory
 *
 * Factory for creating transport instances based on configuration.
 * Provides a unified interface for instantiating any transport type.
 *
 * Supports official MCP transports: stdio and HTTP (with SSE streaming)
 */

import { ITransport, TransportConfig } from './types.js';
import { StdioTransport } from './stdio-transport.js';
import { HTTPTransport } from './http-transport.js';
import { MCPEngine } from '../core/mcp-engine.js';
import { logger } from '../utils/logger.js';

/**
 * Create a transport instance based on configuration
 *
 * @param config - Transport configuration
 * @param engine - MCPEngine instance (required for HTTP transport)
 * @returns Transport instance
 * @throws Error if transport type is not supported
 */
export function createTransport(config: TransportConfig, engine?: MCPEngine): ITransport {
  logger.info('Creating transport', { type: config.type });

  switch (config.type) {
    case 'stdio':
      return new StdioTransport(config);

    case 'http':
      return new HTTPTransport(config, engine);

    default:
      // TypeScript exhaustiveness check
      const _exhaustive: never = config;
      throw new Error(`Unsupported transport type: ${(_exhaustive as any).type}`);
  }
}

/**
 * Validate transport configuration
 *
 * @param config - Transport configuration to validate
 * @returns true if valid, throws error otherwise
 */
export function validateTransportConfig(config: TransportConfig): boolean {
  if (!config.type) {
    throw new Error('Transport type is required');
  }

  if (!config.options) {
    throw new Error('Transport options are required');
  }

  // Type-specific validation
  switch (config.type) {
    case 'stdio':
      // stdio has no required options
      break;
    
    case 'http':
      if (!config.options.host) {
        throw new Error(`${config.type} transport requires host option`);
      }
      if (!config.options.port) {
        throw new Error(`${config.type} transport requires port option`);
      }
      break;
    
    default:
      throw new Error(`Unknown transport type: ${(config as any).type}`);
  }

  logger.debug('Transport configuration validated', { type: config.type });
  return true;
}

/**
 * Get default configuration for a transport type
 *
 * @param type - Transport type
 * @returns Default configuration
 */
export function getDefaultTransportConfig(type: TransportConfig['type']): TransportConfig {
  switch (type) {
    case 'stdio':
      return {
        type: 'stdio',
        options: {},
      };
    
    case 'http':
      return {
        type: 'http',
        options: {
          host: '0.0.0.0',
          port: 3000,
          path: '/mcp',
          cors: {
            enabled: true,
            origins: ['*'],
            credentials: false,
          },
          timeout: 30000,
        },
      };
    
    default:
      throw new Error(`Unknown transport type: ${type}`);
  }
}
