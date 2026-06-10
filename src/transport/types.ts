/**
 * Transport abstraction types for MCP Proxy
 * Supports: stdio, HTTP (with SSE for streaming)
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';

/**
 * Transport type identifiers
 * Only official MCP transports as per specification
 */
export type TransportType = 'stdio' | 'http';

/**
 * Transport lifecycle states
 */
export enum TransportState {
  IDLE = 'idle',
  INITIALIZING = 'initializing',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  READY = 'ready',
  DISCONNECTING = 'disconnecting',
  DISCONNECTED = 'disconnected',
  ERROR = 'error',
}

/**
 * Transport metadata
 */
export interface TransportMetadata {
  type: TransportType;
  clientId?: string;
  clientInfo?: {
    name: string;
    version: string;
    userAgent?: string;
    ipAddress?: string;
    platform?: string;
  };
  connectionTime?: Date;
  requestCount?: number;
  lastActivity?: Date;
}

/**
 * Transport statistics
 */
export interface TransportStats {
  requestCount: number;
  errorCount: number;
  averageLatency: number;
  uptime: number;
  lastRequestTime?: Date;
  bytesReceived?: number;
  bytesSent?: number;
  activeConnections?: number;
}

/**
 * Transport event handlers
 */
export interface TransportEventHandlers {
  onError?: (error: Error) => void;
  onClose?: () => void;
  onRequest?: (request: unknown) => void;
  onConnect?: (metadata: TransportMetadata) => void;
  onDisconnect?: (reason?: string) => void;
}

/**
 * Base transport interface that all transports must implement
 */
export interface ITransport {
  /**
   * Transport type identifier
   */
  readonly type: TransportType;

  /**
   * Current transport state
   */
  readonly state: TransportState;

  /**
   * Transport metadata
   */
  readonly metadata: TransportMetadata;

  /**
   * Initialize the transport
   * Performs any setup needed before connecting
   */
  initialize(): Promise<void>;

  /**
   * Connect the transport to the MCP server
   * @param server - The MCP server instance to connect to
   */
  connect(server: Server): Promise<void>;

  /**
   * Start listening for requests
   * For server transports, this starts accepting connections
   * For client transports, this may be a no-op
   */
  start(): Promise<void>;

  /**
   * Stop the transport gracefully
   * Closes all connections and cleans up resources
   */
  stop(): Promise<void>;

  /**
   * Check if transport is ready to handle requests
   */
  isReady(): boolean;

  /**
   * Get transport statistics
   */
  getStats(): TransportStats;

  /**
   * Set event handlers
   */
  setEventHandlers(handlers: TransportEventHandlers): void;

  /**
   * Get transport-specific information
   * Returns additional info specific to the transport type
   */
  getTransportInfo(): Record<string, unknown>;
}

/**
 * Transport factory interface
 */
export interface ITransportFactory {
  /**
   * Create a transport instance
   * @param config - Transport-specific configuration
   */
  create(config: TransportConfig): ITransport;

  /**
   * Get supported transport types
   */
  getSupportedTypes(): TransportType[];
}

/**
 * Base transport configuration
 */
export interface BaseTransportConfig {
  type: TransportType;
  enabled?: boolean;
  options?: Record<string, unknown>;
}

/**
 * stdio transport configuration
 */
export interface StdioTransportConfig extends BaseTransportConfig {
  type: 'stdio';
  options?: {
    // stdio-specific options
    encoding?: BufferEncoding;
  };
}

/**
 * HTTP transport configuration
 * Supports both JSON-RPC requests and SSE streaming as per MCP specification
 */
export interface HTTPTransportConfig extends BaseTransportConfig {
  type: 'http';
  options: {
    host: string;
    port: number;
    path?: string;
    tls?: {
      enabled: boolean;
      cert?: string;
      key?: string;
      ca?: string;
    };
    cors?: {
      enabled: boolean;
      origins?: string[];
      methods?: string[];
      allowed_headers?: string[];
      credentials?: boolean;
    };
    auth?: {
      enabled: boolean;
      type: 'bearer' | 'api_key' | 'jwt' | 'basic';
      token_env?: string;
      key_env?: string;
      jwt_secret_env?: string;
      username_env?: string;
      password_env?: string;
    };
    rate_limit?: {
      enabled: boolean;
      window: number;
      max_requests: number;
    };
    timeout?: number;
  };
}

/**
 * Union type for all transport configurations
 */
export type TransportConfig =
  | StdioTransportConfig
  | HTTPTransportConfig;

/**
 * Transport settings for the proxy configuration
 */
export interface TransportSettings {
  stdio?: StdioTransportConfig;
  http?: HTTPTransportConfig;
}

/**
 * Transport error types
 */
export enum TransportErrorCode {
  INITIALIZATION_FAILED = 'INITIALIZATION_FAILED',
  CONNECTION_FAILED = 'CONNECTION_FAILED',
  SEND_FAILED = 'SEND_FAILED',
  RECEIVE_FAILED = 'RECEIVE_FAILED',
  TIMEOUT = 'TIMEOUT',
  AUTHENTICATION_FAILED = 'AUTHENTICATION_FAILED',
  INVALID_MESSAGE = 'INVALID_MESSAGE',
  TRANSPORT_CLOSED = 'TRANSPORT_CLOSED',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

/**
 * Transport error class
 */
export class TransportError extends Error {
  constructor(
    public code: TransportErrorCode,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'TransportError';
  }
}

/**
 * Helper function to create transport error
 */
export function createTransportError(
  code: TransportErrorCode,
  message: string,
  details?: Record<string, unknown>
): TransportError {
  return new TransportError(code, message, details);
}

/**
 * Transport connection info
 */
export interface TransportConnectionInfo {
  transportType: TransportType;
  clientId: string;
  connectedAt: Date;
  remoteAddress?: string;
  userAgent?: string;
  protocol?: string;
}

/**
 * Transport message wrapper
 */
export interface TransportMessage<T = unknown> {
  id: string;
  timestamp: Date;
  transportType: TransportType;
  clientId?: string;
  payload: T;
  metadata?: Record<string, unknown>;
}
