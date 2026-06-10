/**
 * Transport Module
 *
 * Exports all transport-related types, classes, and utilities.
 * This is the main entry point for the transport layer.
 *
 * Supports official MCP transports: stdio and HTTP (with SSE streaming)
 */

// Types and interfaces
export * from './types.js';

// Transport implementations
export { StdioTransport } from './stdio-transport.js';
export { HTTPTransport } from './http-transport.js';

// Factory and utilities
export {
  createTransport,
  validateTransportConfig,
  getDefaultTransportConfig,
} from './factory.js';
