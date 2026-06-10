/**
 * HTTP Transport Adapter
 * 
 * Implements the ITransport interface for stateless HTTP communication.
 * This transport is ideal for public APIs and stateless request/response patterns.
 * 
 * Features:
 * - RESTful HTTP endpoints
 * - Stateless request/response
 * - TLS/SSL support
 * - CORS configuration
 * - Authentication (Bearer, API Key, JWT)
 * - Request/response logging
 * - Rate limiting integration
 * - Health check endpoint
 */

import express, { Express, Request, Response, NextFunction } from 'express';
import http, { Server as HttpServer } from 'http';
import https, { Server as HttpsServer } from 'https';
import crypto from 'crypto';
import { readFileSync } from 'fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import {
  ITransport,
  TransportState,
  TransportMetadata,
  TransportStats,
  TransportEventHandlers,
  HTTPTransportConfig,
  createTransportError,
  TransportErrorCode,
  TransportConnectionInfo,
} from './types.js';
import { MCPEngine } from '../core/mcp-engine.js';
import { logger, redactObject } from '../utils/logger.js';

/**
 * HTTP transport implementation
 * Provides stateless HTTP endpoints for MCP protocol
 */
export class HTTPTransport implements ITransport {
  readonly type = 'http' as const;
  private _state: TransportState = TransportState.IDLE;
  private _metadata: TransportMetadata;
  private config: HTTPTransportConfig;
  private app: Express;
  private httpServer?: HttpServer | HttpsServer;
  private engine?: MCPEngine;
  private sessions: Map<string, { transport: StreamableHTTPServerTransport; server: Server }> = new Map();
  private stats: TransportStats = {
    requestCount: 0,
    errorCount: 0,
    averageLatency: 0,
    uptime: 0,
    activeConnections: 0,
  };
  private startTime?: Date;
  private eventHandlers: TransportEventHandlers = {};

  constructor(config: HTTPTransportConfig, engine?: MCPEngine) {
    this.config = config;
    this.engine = engine;
    this.app = express();
    this._metadata = {
      type: 'http',
      clientId: `http-server_${process.pid}`,
      clientInfo: {
        name: 'http-transport',
        version: '1.0.0',
        platform: process.platform,
      },
    };

    logger.debug('HTTPTransport created', {
      host: config.options.host,
      port: config.options.port,
      tls: config.options.tls?.enabled,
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
      logger.info('Initializing HTTP transport');
      this._state = TransportState.INITIALIZING;

      // Setup middleware
      this.setupMiddleware();

      this.startTime = new Date();
      this._state = TransportState.CONNECTING;
      logger.info('HTTP transport initialized successfully');
    } catch (error) {
      this._state = TransportState.ERROR;
      const transportError = createTransportError(
        TransportErrorCode.INITIALIZATION_FAILED,
        'Failed to initialize HTTP transport',
        { error: error instanceof Error ? error.message : String(error) }
      );
      logger.error('HTTP transport initialization failed', { error: transportError });
      this.handleError(transportError);
      throw transportError;
    }
  }

  async connect(_server: Server): Promise<void> {
    try {
      logger.info('Connecting HTTP transport (per-session mode)');

      if (!this.engine) {
        throw new Error('MCPEngine not provided — pass engine to HTTPTransport constructor');
      }

      // Setup routes (sessions are created on-demand per client)
      this.setupRoutes();

      this._state = TransportState.CONNECTED;
      this._metadata.connectionTime = new Date();

      logger.info('HTTP transport connected successfully');

      // Notify connection
      if (this.eventHandlers.onConnect) {
        this.eventHandlers.onConnect(this._metadata);
      }
    } catch (error) {
      this._state = TransportState.ERROR;
      const transportError = createTransportError(
        TransportErrorCode.CONNECTION_FAILED,
        'Failed to connect HTTP transport',
        { error: error instanceof Error ? error.message : String(error) }
      );
      logger.error('HTTP transport connection failed', { error: transportError });
      this.handleError(transportError);
      throw transportError;
    }
  }

  async start(): Promise<void> {
    try {
      logger.info('Starting HTTP transport server');

      await this.startHttpServer();

      this._state = TransportState.READY;
      logger.info('HTTP transport started and ready', {
        host: this.config.options.host,
        port: this.config.options.port,
        protocol: this.config.options.tls?.enabled ? 'https' : 'http',
      });
    } catch (error) {
      this._state = TransportState.ERROR;
      const transportError = createTransportError(
        TransportErrorCode.UNKNOWN_ERROR,
        'Failed to start HTTP transport',
        { error: error instanceof Error ? error.message : String(error) }
      );
      logger.error('HTTP transport start failed', { error: transportError });
      this.handleError(transportError);
      throw transportError;
    }
  }

  async stop(): Promise<void> {
    try {
      logger.info('Stopping HTTP transport');
      this._state = TransportState.DISCONNECTING;

      // Close all active sessions
      for (const [sessionId, { transport, server }] of this.sessions) {
        try {
          await server.close();
          await transport.close();
          logger.debug('Session closed during shutdown', { sessionId });
        } catch (err) {
          logger.warn('Error closing session during shutdown', { sessionId, error: err });
        }
      }
      this.sessions.clear();

      // Notify close handlers
      if (this.eventHandlers.onClose) {
        this.eventHandlers.onClose();
      }

      // Close HTTP server
      if (this.httpServer) {
        await new Promise<void>((resolve) => {
          this.httpServer!.close(() => {
            logger.info('HTTP server closed');
            resolve();
          });
        });
      }

      this._state = TransportState.DISCONNECTED;
      logger.info('HTTP transport stopped successfully');
    } catch (error) {
      this._state = TransportState.ERROR;
      logger.error('Error stopping HTTP transport', { error });
      throw error;
    }
  }

  isReady(): boolean {
    return this._state === TransportState.READY;
  }

  getStats(): TransportStats {
    if (this.startTime) {
      this.stats.uptime = Date.now() - this.startTime.getTime();
    }
    return { ...this.stats };
  }

  setEventHandlers(handlers: TransportEventHandlers): void {
    this.eventHandlers = { ...this.eventHandlers, ...handlers };
    logger.debug('Event handlers set for HTTP transport', {
      handlers: Object.keys(handlers),
    });
  }

  getTransportInfo(): Record<string, unknown> {
    return {
      type: 'http',
      host: this.config.options.host,
      port: this.config.options.port,
      protocol: this.config.options.tls?.enabled ? 'https' : 'http',
      path: this.config.options.path || '/mcp',
      tls: this.config.options.tls?.enabled || false,
      cors: this.config.options.cors?.enabled || false,
      auth: this.config.options.auth?.enabled || false,
      timeout: this.config.options.timeout || 30000,
    };
  }

  /**
   * Setup Express middleware
   */
  private setupMiddleware(): void {
    // Body parser
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true }));

    // Request logging
    this.app.use((req, _res, next) => {
      logger.debug('HTTP request received', {
        method: req.method,
        path: req.path,
        ip: req.ip,
      });
      next();
    });

    // CORS
    if (this.config.options.cors?.enabled) {
      this.app.use(this.corsMiddleware.bind(this));
    }

    // Authentication
    if (this.config.options.auth?.enabled) {
      this.app.use(this.authMiddleware.bind(this));
    }

    logger.debug('Middleware setup complete');
  }

  /**
   * Setup Express routes with per-session transport management
   */
  private setupRoutes(): void {
    const basePath = this.config.options.path || '/mcp';

    // Health check endpoint
    this.app.get(`${basePath}/health`, (_req, res) => {
      res.json({
        status: 'healthy',
        transport: 'http',
        uptime: this.getStats().uptime,
        state: this._state,
        stats: this.getStats(),
        activeSessions: this.sessions.size,
      });
    });

    // MCP endpoint - POST for requests
    this.app.post(`${basePath}`, async (req, res) => {
      const startTime = Date.now();
      try {
        // Log incoming request (redact sensitive fields)
        logger.info('Incoming MCP request', {
          method: req.body?.method,
          params: redactObject(req.body?.params),
          id: req.body?.id,
        });

        const sessionId = req.headers['mcp-session-id'] as string | undefined;
        let transport: StreamableHTTPServerTransport;

        if (sessionId && this.sessions.has(sessionId)) {
          // Existing session — reuse its transport
          transport = this.sessions.get(sessionId)!.transport;
        } else if (!sessionId && isInitializeRequest(req.body)) {
          // New client initialize — create per-session transport + server
          const session = await this.createSession();
          transport = session.transport;
        } else {
          // Invalid: no session ID for non-initialize request, or unknown session
          res.status(400).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: 'Bad Request: No valid session. Send an initialize request first.',
            },
            id: req.body?.id ?? null,
          });
          return;
        }

        await transport.handleRequest(req, res, req.body);

        const duration = Date.now() - startTime;
        this.recordRequest(duration);

        if (this.eventHandlers.onRequest) {
          const connectionInfo: TransportConnectionInfo = {
            transportType: 'http',
            clientId: `http_${Date.now()}`,
            connectedAt: new Date(),
            remoteAddress: req.ip,
            userAgent: req.headers['user-agent'] as string,
            protocol: req.protocol,
          };
          this.eventHandlers.onRequest(connectionInfo);
        }
      } catch (error) {
        logger.error('Error handling MCP request', {
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
          method: req.body?.method,
        });
        this.recordError(error as Error);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to process MCP request' });
        }
      }
    });

    // MCP endpoint - GET for SSE streaming
    this.app.get(`${basePath}`, async (req, res) => {
      try {
        const sessionId = req.headers['mcp-session-id'] as string | undefined;
        if (!sessionId || !this.sessions.has(sessionId)) {
          res.status(400).json({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Invalid or missing session ID' },
            id: null,
          });
          return;
        }

        const { transport } = this.sessions.get(sessionId)!;
        await transport.handleRequest(req, res);
      } catch (error) {
        logger.error('Error handling SSE request', { error });
        this.recordError(error as Error);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to establish SSE connection' });
        }
      }
    });

    // MCP endpoint - DELETE for session cleanup
    this.app.delete(`${basePath}`, async (req, res) => {
      try {
        const sessionId = req.headers['mcp-session-id'] as string | undefined;
        if (!sessionId || !this.sessions.has(sessionId)) {
          res.status(400).json({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Invalid or missing session ID' },
            id: null,
          });
          return;
        }

        logger.info('Session cleanup requested', { sessionId });

        const { transport } = this.sessions.get(sessionId)!;
        await transport.handleRequest(req, res);
      } catch (error) {
        logger.error('Error handling session cleanup', {
          error: error instanceof Error ? error.message : String(error),
        });
        this.recordError(error as Error);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to cleanup session' });
        }
      }
    });

    // 404 handler
    this.app.use((_req, res) => {
      res.status(404).json({ error: 'Not found' });
    });

    // Error handler
    this.app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      logger.error('Express error', { error: err });
      this.recordError(err);
      res.status(500).json({ error: 'Internal server error' });
    });

    logger.debug('Routes setup complete', { basePath });
  }

  /**
   * Create a new per-session transport + server pair
   */
  private async createSession(): Promise<{ transport: StreamableHTTPServerTransport; server: Server }> {
    let transport!: StreamableHTTPServerTransport;

    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (sessionId: string) => {
        this.sessions.set(sessionId, { transport, server });
        logger.info('New MCP session created', { sessionId, activeSessions: this.sessions.size });
      },
    });

    transport.onclose = () => {
      const sid = transport.sessionId;
      if (sid && this.sessions.has(sid)) {
        this.sessions.delete(sid);
        logger.info('MCP session closed', { sessionId: sid, activeSessions: this.sessions.size });
      }
    };

    transport.onerror = (error) => {
      logger.error('Session transport error', {
        sessionId: transport.sessionId,
        error: error.message,
      });
      this.recordError(error);
    };

    const server = this.engine!.createServer();
    await server.connect(transport);

    return { transport, server };
  }

  /**
   * Start HTTP/HTTPS server
   */
  private async startHttpServer(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        const { host, port, tls } = this.config.options;

        if (tls?.enabled && tls.key && tls.cert) {
          // HTTPS server
          const options = {
            key: readFileSync(tls.key),
            cert: readFileSync(tls.cert),
            ca: tls.ca ? readFileSync(tls.ca) : undefined,
          };
          this.httpServer = https.createServer(options, this.app);
          logger.info('Created HTTPS server');
        } else {
          // HTTP server
          this.httpServer = http.createServer(this.app);
          logger.info('Created HTTP server');
        }

        if (!this.httpServer) {
          throw new Error('Failed to create HTTP server');
        }

        this.httpServer.listen(port, host, () => {
          logger.info('HTTP server listening', { host, port });
          resolve();
        });

        this.httpServer.on('error', (error) => {
          logger.error('HTTP server error', { error });
          this.recordError(error);
          reject(error);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * CORS middleware
   */
  private corsMiddleware(req: Request, res: Response, next: NextFunction): void {
    const { origins, credentials } = this.config.options.cors!;
    const origin = req.headers.origin;

    // Check if origin is allowed
    if (origins && origins.length > 0 && !origins.includes('*')) {
      if (!origin || !origins.includes(origin)) {
        res.status(403).json({ error: 'CORS: Origin not allowed' });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');

    if (credentials) {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }

    // Handle preflight
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  }

  /**
   * Authentication middleware
   */
  private authMiddleware(req: Request, res: Response, next: NextFunction): void {
    const { type, token_env, key_env, jwt_secret_env } = this.config.options.auth!;

    if (type === 'bearer') {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Missing or invalid authorization header' });
        return;
      }

      const token = authHeader.substring(7);
      const validToken = process.env[token_env || 'MCP_AUTH_TOKEN'];

      if (!validToken) {
        res.status(500).json({ error: 'Bearer authentication is not configured on the server' });
        return;
      }

      if (!this.constantTimeEquals(token, validToken)) {
        res.status(401).json({ error: 'Invalid token' });
        return;
      }
    } else if (type === 'api_key') {
      const apiKey = req.headers['x-api-key'] as string;
      const validKey = process.env[key_env || 'MCP_API_KEY'];

      if (!validKey) {
        res.status(500).json({ error: 'API key authentication is not configured on the server' });
        return;
      }

      if (!apiKey || !this.constantTimeEquals(apiKey, validKey)) {
        res.status(401).json({ error: 'Invalid API key' });
        return;
      }
    } else if (type === 'jwt') {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Missing JWT token' });
        return;
      }

      const token = authHeader.substring(7);
      const secret = process.env[jwt_secret_env || 'JWT_SECRET'];

      if (!secret) {
        res.status(500).json({ error: 'JWT authentication is not configured on the server' });
        return;
      }

      const validation = this.validateJwt(token, secret);
      if (!validation.valid) {
        res.status(401).json({ error: validation.error || 'Invalid JWT token' });
        return;
      }
    }

    next();
  }

  private constantTimeEquals(a: string, b: string): boolean {
    const left = Buffer.from(a, 'utf8');
    const right = Buffer.from(b, 'utf8');

    // Pad shorter buffer to avoid length-based timing leak
    const maxLen = Math.max(left.length, right.length);
    const paddedLeft = Buffer.alloc(maxLen);
    const paddedRight = Buffer.alloc(maxLen);
    left.copy(paddedLeft);
    right.copy(paddedRight);

    const contentsEqual = crypto.timingSafeEqual(paddedLeft, paddedRight);
    return contentsEqual && left.length === right.length;
  }

  private validateJwt(token: string, secret: string): { valid: boolean; error?: string } {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return { valid: false, error: 'Invalid JWT format' };
    }

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(signingInput)
      .digest('base64url');

    if (!this.constantTimeEquals(encodedSignature, expectedSignature)) {
      return { valid: false, error: 'Invalid JWT signature' };
    }

    try {
      const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
      const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));

      if (header.alg !== 'HS256') {
        return { valid: false, error: 'Unsupported JWT algorithm' };
      }

      if (payload.exp && typeof payload.exp === 'number') {
        const now = Math.floor(Date.now() / 1000);
        if (payload.exp <= now) {
          return { valid: false, error: 'JWT token has expired' };
        }
      }

      if (payload.nbf && typeof payload.nbf === 'number') {
        const now = Math.floor(Date.now() / 1000);
        if (payload.nbf > now) {
          return { valid: false, error: 'JWT token is not active yet' };
        }
      }

      return { valid: true };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : 'Invalid JWT payload',
      };
    }
  }

  /**
   * Record request for statistics
   */
  private recordRequest(latency: number): void {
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
  private recordError(error: Error): void {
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
 * Factory function to create HTTP transport
 */
export function createHTTPTransport(config: HTTPTransportConfig): HTTPTransport {
  return new HTTPTransport(config);
}
