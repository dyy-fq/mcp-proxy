/**
 * REST client with circuit breaker and retry logic
 */

import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import CircuitBreaker from 'opossum';
import { ServiceConfig, HttpMethod } from '../types/config.js';
import { AuthHeaders } from '../auth/types.js';
import {
  UpstreamError,
  TimeoutError,
  CircuitBreakerError,
  toProxyError,
} from '../utils/errors.js';
import { logger, logCircuitBreakerEvent } from '../utils/logger.js';

/**
 * REST request options
 */
export interface RestRequestOptions {
  method: HttpMethod;
  path: string;
  params?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
  timeout?: number;
  signal?: AbortSignal;
}

/**
 * REST response
 */
export interface RestResponse<T = unknown> {
  status: number;
  data: T;
  headers: Record<string, string>;
}

/**
 * REST client class
 */
export class RestClient {
  private axiosInstance: AxiosInstance;
  private circuitBreaker?: CircuitBreaker;
  private serviceConfig: ServiceConfig;

  constructor(serviceConfig: ServiceConfig) {
    this.serviceConfig = serviceConfig;

    // Create axios instance
    this.axiosInstance = axios.create({
      baseURL: serviceConfig.base_url,
      timeout: serviceConfig.timeout || 30000,
      headers: serviceConfig.headers || {},
    });

    // Setup circuit breaker if enabled
    if (serviceConfig.circuit_breaker?.enabled) {
      this.setupCircuitBreaker();
    }

    logger.debug('REST client created', {
      service: serviceConfig.name,
      baseUrl: serviceConfig.base_url,
      circuitBreakerEnabled: serviceConfig.circuit_breaker?.enabled,
      retryEnabled: serviceConfig.retry?.enabled,
    });
  }

  /**
   * Setup circuit breaker
   */
  private setupCircuitBreaker(): void {
    const config = this.serviceConfig.circuit_breaker!;

    this.circuitBreaker = new CircuitBreaker(
      async (options: RestRequestOptions, authHeaders?: AuthHeaders) => this.executeWithRetry(options, authHeaders),
      {
        timeout: config.timeout,
        errorThresholdPercentage: config.error_threshold,
        resetTimeout: config.reset_timeout,
        volumeThreshold: config.volume_threshold,
        name: this.serviceConfig.name,
      }
    );

    // Event handlers
    this.circuitBreaker.on('open', () => {
      logCircuitBreakerEvent(this.serviceConfig.name, 'open', 'Error threshold exceeded');
    });

    this.circuitBreaker.on('halfOpen', () => {
      logCircuitBreakerEvent(this.serviceConfig.name, 'half-open', 'Testing service recovery');
    });

    this.circuitBreaker.on('close', () => {
      logCircuitBreakerEvent(this.serviceConfig.name, 'close', 'Service recovered');
    });

    logger.debug('Circuit breaker configured', {
      service: this.serviceConfig.name,
      timeout: config.timeout,
      errorThreshold: config.error_threshold,
    });
  }

  /**
   * Make a request
   */
  async request<T = unknown>(
    options: RestRequestOptions,
    authHeaders?: AuthHeaders
  ): Promise<RestResponse<T>> {
    try {
      if (this.circuitBreaker) {
        return await this.circuitBreaker.fire(options, authHeaders) as RestResponse<T>;
      }

      return await this.executeWithRetry<T>(options, authHeaders);
    } catch (error) {
      // Handle circuit breaker errors
      if (error instanceof Error && error.message.includes('breaker is open')) {
        throw new CircuitBreakerError(
          `Service ${this.serviceConfig.name} is temporarily unavailable`,
          { service: this.serviceConfig.name }
        );
      }

      throw toProxyError(error);
    }
  }

  /**
   * Execute request with retry and exponential backoff
   */
  private async executeWithRetry<T = unknown>(
    options: RestRequestOptions,
    authHeaders?: AuthHeaders
  ): Promise<RestResponse<T>> {
    const retryConfig = this.serviceConfig.retry;

    if (!retryConfig?.enabled) {
      return this.executeRequest<T>(options, authHeaders);
    }

    const maxAttempts = retryConfig.max_attempts;
    const baseDelay = retryConfig.backoff_ms;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.executeRequest<T>(options, authHeaders);
      } catch (error) {
        lastError = error;

        if (!this.isRetryable(error) || attempt === maxAttempts) {
          throw error;
        }

        if (options.signal?.aborted) {
          throw error;
        }

        const exponential = baseDelay * Math.pow(2, attempt - 1);
        const delay = exponential * (0.5 + Math.random() * 0.5);

        logger.debug('Retrying request', {
          service: this.serviceConfig.name,
          method: options.method,
          attempt,
          maxAttempts,
          nextDelay: delay,
        });

        await this.sleep(delay, options.signal);
      }
    }

    throw lastError;
  }

  /**
   * Determine if an error is retryable
   */
  private isRetryable(error: unknown): boolean {
    if (error instanceof TimeoutError) {
      return true;
    }

    if (error instanceof UpstreamError) {
      return error.statusCode >= 500;
    }

    if (error instanceof CircuitBreakerError) {
      return false;
    }

    if (error instanceof Error && error.message === 'Request cancelled') {
      return false;
    }

    return false;
  }

  /**
   * Sleep with abort signal support
   */
  private sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error('Request cancelled'));
        return;
      }

      const timer = setTimeout(resolve, ms);

      signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(new Error('Request cancelled'));
      }, { once: true });
    });
  }

  /**
   * Execute HTTP request
   */
  private async executeRequest<T = unknown>(
    options: RestRequestOptions,
    authHeaders?: AuthHeaders
  ): Promise<RestResponse<T>> {
    const startTime = Date.now();

    try {
      // Build request config
      const config: AxiosRequestConfig = {
        method: options.method,
        url: this.buildUrl(options.path, options.params),
        headers: {
          ...this.serviceConfig.headers,
          ...authHeaders,
          ...options.headers,
        },
        timeout: options.timeout || this.serviceConfig.timeout,
        signal: options.signal,
      };

      // Add body for non-GET requests
      if (options.body && options.method !== 'GET' && options.method !== 'HEAD') {
        config.data = options.body;
      }

      logger.debug('Making REST request', {
        service: this.serviceConfig.name,
        method: options.method,
        url: config.url,
      });

      // Make request
      const response: AxiosResponse<T> = await this.axiosInstance.request(config);

      const duration = Date.now() - startTime;

      logger.debug('REST request successful', {
        service: this.serviceConfig.name,
        method: options.method,
        status: response.status,
        duration,
      });

      return {
        status: response.status,
        data: response.data,
        headers: response.headers as Record<string, string>,
      };
    } catch (error) {
      const duration = Date.now() - startTime;

      if (axios.isAxiosError(error)) {
        // Cancellation error
        if (error.code === 'ERR_CANCELED' || error.message.includes('cancel')) {
          logger.info('REST request cancelled', {
            service: this.serviceConfig.name,
            method: options.method,
            duration,
          });

          throw new Error('Request cancelled');
        }

        // Timeout error
        if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          logger.error('REST request timeout', {
            service: this.serviceConfig.name,
            method: options.method,
            duration,
          });

          throw new TimeoutError('Request timeout', {
            service: this.serviceConfig.name,
            timeout: options.timeout || this.serviceConfig.timeout,
          });
        }

        // HTTP error response
        if (error.response) {
          logger.error('REST request failed', {
            service: this.serviceConfig.name,
            method: options.method,
            status: error.response.status,
            duration,
          });

          throw new UpstreamError(
            `Upstream service error: ${error.message}`,
            error.response.status,
            error.response.data
          );
        }

        // Network error
        logger.error('REST request network error', {
          service: this.serviceConfig.name,
          method: options.method,
          error: error.message,
          duration,
        });

        throw new UpstreamError(`Network error: ${error.message}`, 503);
      }

      throw error;
    }
  }

  /**
   * Build URL with path parameters and query parameters
   */
  private buildUrl(path: string, params?: Record<string, unknown>): string {
    if (!params) {
      return path;
    }

    let url = path;
    const queryParams: Record<string, string> = {};

    // Replace path parameters
    for (const [key, value] of Object.entries(params)) {
      const placeholder = `{${key}}`;
      if (url.includes(placeholder)) {
        url = url.replaceAll(placeholder, encodeURIComponent(String(value)));
      } else {
        // Add as query parameter
        queryParams[key] = String(value);
      }
    }

    // Add query parameters
    if (Object.keys(queryParams).length > 0) {
      const queryString = new URLSearchParams(queryParams).toString();
      url += (url.includes('?') ? '&' : '?') + queryString;
    }

    return url;
  }

  /**
   * Ping the service health endpoint
   * Returns response time in ms, or throws on failure
   */
  async ping(path: string, timeoutMs: number = 5000): Promise<number> {
    const start = Date.now();
    await this.axiosInstance.request({
      method: 'GET',
      url: path,
      timeout: timeoutMs,
    });
    return Date.now() - start;
  }

  /**
   * Get circuit breaker state
   */
  getCircuitBreakerState(): string | undefined {
    if (!this.circuitBreaker) {
      return undefined;
    }

    if (this.circuitBreaker.opened) {
      return 'open';
    }

    if (this.circuitBreaker.halfOpen) {
      return 'half-open';
    }

    return 'closed';
  }

  /**
   * Get circuit breaker stats
   */
  getCircuitBreakerStats() {
    if (!this.circuitBreaker) {
      return undefined;
    }

    return this.circuitBreaker.stats;
  }
}

/**
 * Create REST client for a service
 */
export function createRestClient(serviceConfig: ServiceConfig): RestClient {
  return new RestClient(serviceConfig);
}
