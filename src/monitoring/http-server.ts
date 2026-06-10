/**
 * HTTP server for health checks and metrics
 */

import express, { Express, Request, Response } from 'express';
import { Server } from 'http';
import { HealthChecker } from './health.js';
import { metricsCollector } from './metrics.js';
import { logger } from '../utils/logger.js';

/**
 * HTTP monitoring server
 */
export class MonitoringServer {
  private app: Express;
  private server?: Server;
  private healthChecker: HealthChecker;
  private port: number;

  constructor(healthChecker: HealthChecker, port: number = 8080) {
    this.healthChecker = healthChecker;
    this.port = port;
    this.app = express();

    this.setupRoutes();
  }

  /**
   * Setup HTTP routes
   */
  private setupRoutes(): void {
    // Health check endpoint
    this.app.get('/health', async (_req: Request, res: Response) => {
      try {
        const health = await this.healthChecker.check();
        const statusCode = health.status === 'healthy' ? 200 : health.status === 'degraded' ? 200 : 503;
        res.status(statusCode).json(health);
      } catch (error) {
        logger.error('Health check failed', { error });
        res.status(503).json({
          status: 'unhealthy',
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    });

    // Readiness probe
    this.app.get('/ready', async (_req: Request, res: Response) => {
      try {
        const ready = await this.healthChecker.isReady();
        if (ready) {
          res.status(200).json({ status: 'ready' });
        } else {
          res.status(503).json({ status: 'not ready' });
        }
      } catch (error) {
        res.status(503).json({ status: 'not ready', error: 'Health check failed' });
      }
    });

    // Liveness probe
    this.app.get('/live', (_req: Request, res: Response) => {
      const alive = this.healthChecker.isAlive();
      if (alive) {
        res.status(200).json({ status: 'alive' });
      } else {
        res.status(503).json({ status: 'not alive' });
      }
    });

    // Metrics endpoint (Prometheus format)
    this.app.get('/metrics', async (_req: Request, res: Response) => {
      try {
        const metrics = await metricsCollector.getMetrics();
        res.set('Content-Type', 'text/plain; version=0.0.4');
        res.send(metrics);
      } catch (error) {
        logger.error('Failed to get metrics', { error });
        res.status(500).json({ error: 'Failed to get metrics' });
      }
    });

    // Metrics endpoint (JSON format)
    this.app.get('/metrics/json', async (_req: Request, res: Response) => {
      try {
        const metrics = await metricsCollector.getMetricsJSON();
        res.json(metrics);
      } catch (error) {
        logger.error('Failed to get metrics', { error });
        res.status(500).json({ error: 'Failed to get metrics' });
      }
    });

    // Simple status endpoint
    this.app.get('/status', async (_req: Request, res: Response) => {
      try {
        const status = await this.healthChecker.getSimpleStatus();
        res.json(status);
      } catch (error) {
        res.status(500).json({
          status: 'error',
          message: 'Failed to get status',
        });
      }
    });

    // Root endpoint
    this.app.get('/', (_req: Request, res: Response) => {
      res.json({
        service: 'MCP Proxy Monitoring',
        endpoints: {
          health: '/health',
          ready: '/ready',
          live: '/live',
          metrics: '/metrics',
          metrics_json: '/metrics/json',
          status: '/status',
        },
      });
    });
  }

  /**
   * Start the HTTP server
   */
  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.server = this.app.listen(this.port, () => {
          logger.info('Monitoring server started', { port: this.port });
          resolve();
        });

        this.server.on('error', (error) => {
          logger.error('Monitoring server error', { error });
          reject(error);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Stop the HTTP server
   */
  async stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.server) {
        resolve();
        return;
      }

      this.server.close((error) => {
        if (error) {
          logger.error('Failed to stop monitoring server', { error });
          reject(error);
        } else {
          logger.info('Monitoring server stopped');
          resolve();
        }
      });
    });
  }

  /**
   * Get server port
   */
  getPort(): number {
    return this.port;
  }
}
