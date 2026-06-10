/**
 * Prometheus metrics for monitoring
 */

import { Registry, Counter, Histogram, Gauge } from 'prom-client';
import { logger } from '../utils/logger.js';

/**
 * Metrics collector class
 */
export class MetricsCollector {
  private registry: Registry;

  // Request metrics
  private requestCounter: Counter;
  private requestDuration: Histogram;
  private requestErrors: Counter;

  // Circuit breaker metrics
  private circuitBreakerState: Gauge;
  private circuitBreakerFailures: Counter;

  // Rate limit metrics
  private rateLimitExceeded: Counter;
  private rateLimitRemaining: Gauge;

  // Access control metrics
  private accessDenied: Counter;

  // Tool metrics
  private toolExecutions: Counter;
  private toolExecutionDuration: Histogram;

  constructor() {
    this.registry = new Registry();

    // Request metrics
    this.requestCounter = new Counter({
      name: 'mcp_proxy_requests_total',
      help: 'Total number of requests',
      labelNames: ['service', 'tool', 'status'],
      registers: [this.registry],
    });

    this.requestDuration = new Histogram({
      name: 'mcp_proxy_request_duration_seconds',
      help: 'Request duration in seconds',
      labelNames: ['service', 'tool'],
      buckets: [0.1, 0.5, 1, 2, 5, 10, 30],
      registers: [this.registry],
    });

    this.requestErrors = new Counter({
      name: 'mcp_proxy_request_errors_total',
      help: 'Total number of request errors',
      labelNames: ['service', 'tool', 'error_type'],
      registers: [this.registry],
    });

    // Circuit breaker metrics
    this.circuitBreakerState = new Gauge({
      name: 'mcp_proxy_circuit_breaker_state',
      help: 'Circuit breaker state (0=closed, 1=open, 2=half-open)',
      labelNames: ['service'],
      registers: [this.registry],
    });

    this.circuitBreakerFailures = new Counter({
      name: 'mcp_proxy_circuit_breaker_failures_total',
      help: 'Total number of circuit breaker failures',
      labelNames: ['service'],
      registers: [this.registry],
    });

    // Rate limit metrics
    this.rateLimitExceeded = new Counter({
      name: 'mcp_proxy_rate_limit_exceeded_total',
      help: 'Total number of rate limit exceeded',
      labelNames: ['service', 'user'],
      registers: [this.registry],
    });

    this.rateLimitRemaining = new Gauge({
      name: 'mcp_proxy_rate_limit_remaining',
      help: 'Remaining rate limit points',
      labelNames: ['service', 'user'],
      registers: [this.registry],
    });

    // Access control metrics
    this.accessDenied = new Counter({
      name: 'mcp_proxy_access_denied_total',
      help: 'Total number of access denied',
      labelNames: ['service', 'tool', 'reason'],
      registers: [this.registry],
    });

    // Tool metrics
    this.toolExecutions = new Counter({
      name: 'mcp_proxy_tool_executions_total',
      help: 'Total number of tool executions',
      labelNames: ['service', 'tool', 'result'],
      registers: [this.registry],
    });

    this.toolExecutionDuration = new Histogram({
      name: 'mcp_proxy_tool_execution_duration_seconds',
      help: 'Tool execution duration in seconds',
      labelNames: ['service', 'tool'],
      buckets: [0.1, 0.5, 1, 2, 5, 10, 30, 60],
      registers: [this.registry],
    });

    logger.info('Metrics collector initialized');
  }

  /**
   * Record a request
   */
  recordRequest(service: string, tool: string, status: string): void {
    this.requestCounter.inc({ service, tool, status });
  }

  /**
   * Record request duration
   */
  recordRequestDuration(service: string, tool: string, durationSeconds: number): void {
    this.requestDuration.observe({ service, tool }, durationSeconds);
  }

  /**
   * Record request error
   */
  recordRequestError(service: string, tool: string, errorType: string): void {
    this.requestErrors.inc({ service, tool, error_type: errorType });
  }

  /**
   * Set circuit breaker state
   */
  setCircuitBreakerState(service: string, state: 'closed' | 'open' | 'half-open'): void {
    const stateValue = state === 'closed' ? 0 : state === 'open' ? 1 : 2;
    this.circuitBreakerState.set({ service }, stateValue);
  }

  /**
   * Record circuit breaker failure
   */
  recordCircuitBreakerFailure(service: string): void {
    this.circuitBreakerFailures.inc({ service });
  }

  /**
   * Record rate limit exceeded
   */
  recordRateLimitExceeded(service: string, user: string): void {
    this.rateLimitExceeded.inc({ service, user });
  }

  /**
   * Set rate limit remaining
   */
  setRateLimitRemaining(service: string, user: string, remaining: number): void {
    this.rateLimitRemaining.set({ service, user }, remaining);
  }

  /**
   * Record access denied
   */
  recordAccessDenied(service: string, tool: string, reason: string): void {
    this.accessDenied.inc({ service, tool, reason });
  }

  /**
   * Record tool execution
   */
  recordToolExecution(service: string, tool: string, result: 'success' | 'error'): void {
    this.toolExecutions.inc({ service, tool, result });
  }

  /**
   * Record tool execution duration
   */
  recordToolExecutionDuration(service: string, tool: string, durationSeconds: number): void {
    this.toolExecutionDuration.observe({ service, tool }, durationSeconds);
  }

  /**
   * Get metrics in Prometheus format
   */
  async getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  /**
   * Get metrics as JSON
   */
  async getMetricsJSON(): Promise<unknown> {
    return this.registry.getMetricsAsJSON();
  }

  /**
   * Reset all metrics
   */
  reset(): void {
    this.registry.resetMetrics();
    logger.info('Metrics reset');
  }
}

/**
 * Singleton instance
 */
export const metricsCollector = new MetricsCollector();
