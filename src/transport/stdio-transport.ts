/**
 * stdio Transport Adapter
 * 
 * Implements the ITransport interface for standard input/output communication.
 * This is the default transport for desktop applications and local development.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ITransport,
  TransportState,
  TransportMetadata,
  TransportStats,
  TransportEventHandlers,
  StdioTransportConfig,
  createTransportError,
  TransportErrorCode,
} from './types.js';
import { logger } from '../utils/logger.js';

/**
 * stdio transport implementation
 * Uses process stdin/stdout for communication
 */
export class StdioTransport implements ITransport {
  readonly type = 'stdio' as const;
  private _state: TransportState = TransportState.IDLE;
  private _metadata: TransportMetadata;
  private transport?: StdioServerTransport;
  private config: StdioTransportConfig;
  private stats: TransportStats = {
    requestCount: 0,
    errorCount: 0,
    averageLatency: 0,
    uptime: 0,
  };
  private startTime?: Date;
  private eventHandlers: TransportEventHandlers = {};

  constructor(config?: StdioTransportConfig) {
    this.config = config || {
      type: 'stdio',
      enabled: true,
      options: {
        encoding: 'utf-8',
      },
    };

    this._metadata = {
      type: 'stdio',
      clientId: `stdio_${process.pid}`,
      clientInfo: {
        name: 'stdio-client',
        version: '1.0.0',
        platform: process.platform,
      },
    };

    logger.debug('StdioTransport created', {
      clientId: this._metadata.clientId,
      pid: process.pid,
    });
  }

  get state(): TransportState {
    return this._state;
  }

  get metadata(): TransportMetadata {
    return this._metadata;
  }

  async initialize(): Promise<void> {
    try {
      logger.info('Initializing stdio transport');
      this._state = TransportState.INITIALIZING;

      // Create stdio transport
      this.transport = new StdioServerTransport();
      this.startTime = new Date();

      this._state = TransportState.CONNECTING;
      logger.info('stdio transport initialized successfully');
    } catch (error) {
      this._state = TransportState.ERROR;
      const transportError = createTransportError(
        TransportErrorCode.INITIALIZATION_FAILED,
        'Failed to initialize stdio transport',
        { error: error instanceof Error ? error.message : String(error) }
      );
      logger.error('stdio transport initialization failed', { error: transportError });
      this.handleError(transportError);
      throw transportError;
    }
  }

  async connect(server: Server): Promise<void> {
    try {
      if (!this.transport) {
        throw createTransportError(
          TransportErrorCode.CONNECTION_FAILED,
          'Transport not initialized'
        );
      }

      logger.info('Connecting stdio transport to MCP server');
      
      await server.connect(this.transport);
      
      this._state = TransportState.CONNECTED;
      this._metadata.connectionTime = new Date();

      logger.info('stdio transport connected successfully');

      // Notify connection
      if (this.eventHandlers.onConnect) {
        this.eventHandlers.onConnect(this._metadata);
      }
    } catch (error) {
      this._state = TransportState.ERROR;
      const transportError = createTransportError(
        TransportErrorCode.CONNECTION_FAILED,
        'Failed to connect stdio transport',
        { error: error instanceof Error ? error.message : String(error) }
      );
      logger.error('stdio transport connection failed', { error: transportError });
      this.handleError(transportError);
      throw transportError;
    }
  }

  async start(): Promise<void> {
    try {
      logger.info('Starting stdio transport');
      
      // stdio transport starts automatically when connected
      // No additional action needed
      
      this._state = TransportState.READY;
      logger.info('stdio transport started and ready');
    } catch (error) {
      this._state = TransportState.ERROR;
      const transportError = createTransportError(
        TransportErrorCode.UNKNOWN_ERROR,
        'Failed to start stdio transport',
        { error: error instanceof Error ? error.message : String(error) }
      );
      logger.error('stdio transport start failed', { error: transportError });
      this.handleError(transportError);
      throw transportError;
    }
  }

  async stop(): Promise<void> {
    try {
      logger.info('Stopping stdio transport');
      this._state = TransportState.DISCONNECTING;

      // Notify close handlers
      if (this.eventHandlers.onClose) {
        this.eventHandlers.onClose();
      }

      // Close the transport
      if (this.transport) {
        await this.transport.close();
      }

      this._state = TransportState.DISCONNECTED;
      logger.info('stdio transport stopped successfully');
    } catch (error) {
      this._state = TransportState.ERROR;
      logger.error('Error stopping stdio transport', { error });
      throw error;
    }
  }

  isReady(): boolean {
    return this._state === TransportState.READY || this._state === TransportState.CONNECTED;
  }

  getStats(): TransportStats {
    if (this.startTime) {
      this.stats.uptime = Date.now() - this.startTime.getTime();
    }
    return { ...this.stats };
  }

  setEventHandlers(handlers: TransportEventHandlers): void {
    this.eventHandlers = { ...this.eventHandlers, ...handlers };
    logger.debug('Event handlers set for stdio transport', {
      handlers: Object.keys(handlers),
    });
  }

  getTransportInfo(): Record<string, unknown> {
    return {
      type: 'stdio',
      pid: process.pid,
      platform: process.platform,
      nodeVersion: process.version,
      encoding: this.config.options?.encoding || 'utf-8',
      stdin: {
        isTTY: process.stdin.isTTY,
        readable: process.stdin.readable,
      },
      stdout: {
        isTTY: process.stdout.isTTY,
        writable: process.stdout.writable,
      },
    };
  }

  /**
   * Record request for statistics
   */
  recordRequest(latency: number): void {
    this.stats.requestCount++;
    this.stats.averageLatency =
      (this.stats.averageLatency * (this.stats.requestCount - 1) + latency) /
      this.stats.requestCount;
    this.stats.lastRequestTime = new Date();
    this._metadata.requestCount = this.stats.requestCount;
    this._metadata.lastActivity = this.stats.lastRequestTime;

    logger.debug('Request recorded', {
      requestCount: this.stats.requestCount,
      latency,
      averageLatency: this.stats.averageLatency,
    });
  }

  /**
   * Record error for statistics
   */
  recordError(error: Error): void {
    this.stats.errorCount++;
    logger.debug('Error recorded', {
      errorCount: this.stats.errorCount,
      error: error.message,
    });
  }

  /**
   * Handle error and notify handlers
   */
  private handleError(error: Error): void {
    this.recordError(error);
    if (this.eventHandlers.onError) {
      try {
        this.eventHandlers.onError(error);
      } catch (handlerError) {
        logger.error('Error in error handler', { error: handlerError });
      }
    }
  }
}

/**
 * Factory function to create stdio transport
 */
export function createStdioTransport(config?: StdioTransportConfig): StdioTransport {
  return new StdioTransport(config);
}
