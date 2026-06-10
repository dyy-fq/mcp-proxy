/**
 * Rate limiting middleware
 */

import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible';
import Redis from 'ioredis';
import { RateLimitConfig } from '../types/config.js';
import { RateLimitError } from '../utils/errors.js';
import { logRateLimitExceeded, logger } from '../utils/logger.js';

/**
 * Rate limiter options
 */
export interface RateLimiterOptions {
  redis?: {
    host: string;
    port: number;
    password?: string;
    db?: number;
  };
}

/**
 * Rate limiter class
 */
export class RateLimiter {
  private limiters: Map<string, RateLimiterMemory | RateLimiterRedis> = new Map();
  private redisClient?: Redis;

  constructor(options?: RateLimiterOptions) {
    if (options?.redis) {
      this.redisClient = new Redis({
        host: options.redis.host,
        port: options.redis.port,
        password: options.redis.password,
        db: options.redis.db || 0,
      });

      logger.info('Rate limiter initialized with Redis', {
        host: options.redis.host,
        port: options.redis.port,
      });
    } else {
      logger.info('Rate limiter initialized with in-memory storage');
    }
  }

  /**
   * Check rate limit for a key
   */
  async checkLimit(
    serviceId: string,
    userId: string,
    config: RateLimitConfig
  ): Promise<boolean> {
    if (!config.enabled) {
      return true;
    }

    const key = `${serviceId}:${userId}`;
    const limiter = this.getLimiter(serviceId, config);

    try {
      await limiter.consume(key);
      return true;
    } catch (error) {
      // Rate limit exceeded
      logRateLimitExceeded(serviceId, userId, config.max_requests);
      return false;
    }
  }

  /**
   * Assert rate limit or throw error
   */
  async assertLimit(
    serviceId: string,
    userId: string,
    config: RateLimitConfig
  ): Promise<void> {
    const allowed = await this.checkLimit(serviceId, userId, config);

    if (!allowed) {
      const retryAfter = Math.ceil(config.window / 1000); // Convert to seconds

      throw new RateLimitError(
        `Rate limit exceeded for service ${serviceId}. Try again in ${retryAfter} seconds.`,
        retryAfter
      );
    }
  }

  /**
   * Get or create rate limiter for a service
   */
  private getLimiter(
    serviceId: string,
    config: RateLimitConfig
  ): RateLimiterMemory | RateLimiterRedis {
    if (this.limiters.has(serviceId)) {
      return this.limiters.get(serviceId)!;
    }

    const options = {
      points: config.max_requests,
      duration: Math.ceil(config.window / 1000), // Convert to seconds
    };

    let limiter: RateLimiterMemory | RateLimiterRedis;

    if (this.redisClient) {
      limiter = new RateLimiterRedis({
        ...options,
        storeClient: this.redisClient,
        keyPrefix: `rate_limit:${serviceId}`,
      });
    } else {
      limiter = new RateLimiterMemory(options);
    }

    this.limiters.set(serviceId, limiter);

    logger.debug('Rate limiter created for service', {
      serviceId,
      maxRequests: config.max_requests,
      window: config.window,
      strategy: config.strategy,
    });

    return limiter;
  }

  /**
   * Get remaining points for a key
   */
  async getRemainingPoints(serviceId: string, userId: string): Promise<number> {
    const limiter = this.limiters.get(serviceId);
    if (!limiter) {
      return -1;
    }

    try {
      const key = `${serviceId}:${userId}`;
      const res = await limiter.get(key);
      return res ? res.remainingPoints : -1;
    } catch {
      return -1;
    }
  }

  /**
   * Reset rate limit for a key
   */
  async resetLimit(serviceId: string, userId: string): Promise<void> {
    const limiter = this.limiters.get(serviceId);
    if (!limiter) {
      return;
    }

    const key = `${serviceId}:${userId}`;
    await limiter.delete(key);

    logger.debug('Rate limit reset', { serviceId, userId });
  }

  /**
   * Close Redis connection
   */
  async close(): Promise<void> {
    if (this.redisClient) {
      await this.redisClient.quit();
      logger.info('Redis connection closed');
    }
  }
}

/**
 * Create rate limiter instance
 */
export function createRateLimiter(options?: RateLimiterOptions): RateLimiter {
  return new RateLimiter(options);
}
