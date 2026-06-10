/**
 * Health check system
 */

import { ProxyConfig } from '../types/config.js';
import { RestClient } from '../rest/client.js';
import { logger } from '../utils/logger.js';

/**
 * Health status
 */
export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';

/**
 * Service health
 */
export interface ServiceHealth {
  status: 'up' | 'down';
  circuit_breaker?: 'closed' | 'open' | 'half-open';
  last_check: string;
  response_time_ms?: number;
  error?: string;
}

/**
 * Overall health response
 */
export interface HealthResponse {
  status: HealthStatus;
  timestamp: string;
  uptime_seconds: number;
  version: string;
  services: Record<string, ServiceHealth>;
  metrics: {
    total_services: number;
    healthy_services: number;
    degraded_services: number;
    unhealthy_services: number;
  };
}

/**
 * Health checker class
 */
export class HealthChecker {
  private config: ProxyConfig;
  private restClients: Map<string, RestClient>;
  private startTime: number;

  constructor(config: ProxyConfig, restClients: Map<string, RestClient>) {
    this.config = config;
    this.restClients = restClients;
    this.startTime = Date.now();

    logger.info('Health checker initialized');
  }

  /**
   * Check overall health
   */
  async check(): Promise<HealthResponse> {
    const timestamp = new Date().toISOString();
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);

    const services: Record<string, ServiceHealth> = {};
    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;

    // Check each service
    for (const service of this.config.services) {
      const serviceHealth = await this.checkService(service.name);
      services[service.name] = serviceHealth;

      if (serviceHealth.status === 'up') {
        if (serviceHealth.circuit_breaker === 'open') {
          degradedCount++;
        } else {
          healthyCount++;
        }
      } else {
        unhealthyCount++;
      }
    }

    // Determine overall status
    let overallStatus: HealthStatus;
    if (unhealthyCount > 0) {
      overallStatus = 'unhealthy';
    } else if (degradedCount > 0) {
      overallStatus = 'degraded';
    } else {
      overallStatus = 'healthy';
    }

    return {
      status: overallStatus,
      timestamp,
      uptime_seconds: uptimeSeconds,
      version: this.config.version,
      services,
      metrics: {
        total_services: this.config.services.length,
        healthy_services: healthyCount,
        degraded_services: degradedCount,
        unhealthy_services: unhealthyCount,
      },
    };
  }

  /**
   * Check individual service health
   */
  private async checkService(serviceName: string): Promise<ServiceHealth> {
    const client = this.restClients.get(serviceName);
    const lastCheck = new Date().toISOString();

    if (!client) {
      return {
        status: 'down',
        last_check: lastCheck,
        error: 'REST client not found',
      };
    }

    const circuitBreakerState = client.getCircuitBreakerState();

    // Find service config to get health_check path
    const serviceConfig = this.config.services.find(s => s.name === serviceName);
    const healthPath = serviceConfig?.health_check?.path;

    // If no health check path configured, fall back to circuit breaker state only
    if (!healthPath) {
      return {
        status: circuitBreakerState === 'open' ? 'down' : 'up',
        circuit_breaker: circuitBreakerState as 'closed' | 'open' | 'half-open' | undefined,
        last_check: lastCheck,
      };
    }

    try {
      const responseTimeMs = await client.ping(healthPath);

      return {
        status: 'up',
        circuit_breaker: circuitBreakerState as 'closed' | 'open' | 'half-open' | undefined,
        last_check: lastCheck,
        response_time_ms: responseTimeMs,
      };
    } catch (error) {
      logger.error('Health check failed for service', {
        service: serviceName,
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      return {
        status: 'down',
        circuit_breaker: circuitBreakerState as 'closed' | 'open' | 'half-open' | undefined,
        last_check: lastCheck,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Check if system is ready
   */
  async isReady(): Promise<boolean> {
    const health = await this.check();
    return health.status !== 'unhealthy';
  }

  /**
   * Check if system is alive
   */
  isAlive(): boolean {
    return true; // If this code is running, the process is alive
  }

  /**
   * Get simple status
   */
  async getSimpleStatus(): Promise<{ status: string; message: string }> {
    const health = await this.check();

    const messages = {
      healthy: 'All systems operational',
      degraded: 'Some services are degraded',
      unhealthy: 'System is unhealthy',
    };

    return {
      status: health.status,
      message: messages[health.status],
    };
  }
}
