import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { RateLimiter, createRateLimiter } from '../../../src/middleware/rate-limiter.js';
import { RateLimitError } from '../../../src/utils/errors.js';
import { RateLimitConfig } from '../../../src/types/config.js';

jest.mock('../../../src/utils/logger.js', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
  logRateLimitExceeded: jest.fn(),
}));

describe('RateLimiter', () => {
  let limiter: RateLimiter;

  const defaultConfig: RateLimitConfig = {
    enabled: true,
    max_requests: 5,
    window: 60000,
    strategy: 'sliding_window',
  };

  beforeEach(() => {
    limiter = new RateLimiter();
  });

  describe('checkLimit', () => {
    it('should return true when rate limiting is disabled', async () => {
      const disabledConfig: RateLimitConfig = { ...defaultConfig, enabled: false };
      const result = await limiter.checkLimit('svc', 'user1', disabledConfig);
      expect(result).toBe(true);
    });

    it('should return true when under the limit', async () => {
      const result = await limiter.checkLimit('svc', 'user1', defaultConfig);
      expect(result).toBe(true);
    });

    it('should return false when limit is exceeded', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc', 'user1', defaultConfig);
      }
      const result = await limiter.checkLimit('svc', 'user1', defaultConfig);
      expect(result).toBe(false);
    });

    it('should track limits per user independently', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc', 'user1', defaultConfig);
      }
      // user1 is exhausted
      expect(await limiter.checkLimit('svc', 'user1', defaultConfig)).toBe(false);
      // user2 is fresh
      expect(await limiter.checkLimit('svc', 'user2', defaultConfig)).toBe(true);
    });

    it('should track limits per service independently', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc1', 'user1', defaultConfig);
      }
      expect(await limiter.checkLimit('svc1', 'user1', defaultConfig)).toBe(false);
      expect(await limiter.checkLimit('svc2', 'user1', defaultConfig)).toBe(true);
    });
  });

  describe('assertLimit', () => {
    it('should not throw when under the limit', async () => {
      await expect(limiter.assertLimit('svc', 'user1', defaultConfig)).resolves.toBeUndefined();
    });

    it('should throw RateLimitError when limit is exceeded', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc', 'user1', defaultConfig);
      }

      await expect(limiter.assertLimit('svc', 'user1', defaultConfig)).rejects.toThrow(
        RateLimitError
      );
    });

    it('should include retryAfter in seconds derived from window', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc', 'user1', defaultConfig);
      }

      try {
        await limiter.assertLimit('svc', 'user1', defaultConfig);
        fail('Expected RateLimitError');
      } catch (e) {
        expect(e).toBeInstanceOf(RateLimitError);
        expect((e as RateLimitError).retryAfter).toBe(60);
      }
    });

    it('should not throw when rate limiting is disabled', async () => {
      const disabledConfig: RateLimitConfig = { ...defaultConfig, enabled: false };
      await expect(limiter.assertLimit('svc', 'user1', disabledConfig)).resolves.toBeUndefined();
    });
  });

  describe('getRemainingPoints', () => {
    it('should return -1 when no limiter exists for the service', async () => {
      const result = await limiter.getRemainingPoints('nonexistent', 'user1');
      expect(result).toBe(-1);
    });

    it('should return remaining points after consuming some', async () => {
      // Initialize the limiter by making a request
      await limiter.checkLimit('svc', 'user1', defaultConfig);
      const remaining = await limiter.getRemainingPoints('svc', 'user1');
      expect(remaining).toBe(defaultConfig.max_requests - 1);
    });

    it('should return 0 when all points are consumed', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc', 'user1', defaultConfig);
      }
      const remaining = await limiter.getRemainingPoints('svc', 'user1');
      expect(remaining).toBe(0);
    });
  });

  describe('resetLimit', () => {
    it('should reset the counter for a specific user', async () => {
      for (let i = 0; i < defaultConfig.max_requests; i++) {
        await limiter.checkLimit('svc', 'user1', defaultConfig);
      }
      expect(await limiter.checkLimit('svc', 'user1', defaultConfig)).toBe(false);

      await limiter.resetLimit('svc', 'user1');
      expect(await limiter.checkLimit('svc', 'user1', defaultConfig)).toBe(true);
    });

    it('should not throw when limiter does not exist', async () => {
      await expect(limiter.resetLimit('nonexistent', 'user1')).resolves.toBeUndefined();
    });
  });

  describe('close', () => {
    it('should not throw when no Redis client is configured', async () => {
      await expect(limiter.close()).resolves.toBeUndefined();
    });
  });

  describe('limiter caching', () => {
    it('should reuse the same limiter instance for a service', async () => {
      await limiter.checkLimit('svc', 'user1', defaultConfig);
      await limiter.checkLimit('svc', 'user2', defaultConfig);
      // Both calls should use the same internal limiter (points still deducted per key)
      const remaining1 = await limiter.getRemainingPoints('svc', 'user1');
      const remaining2 = await limiter.getRemainingPoints('svc', 'user2');
      expect(remaining1).toBe(defaultConfig.max_requests - 1);
      expect(remaining2).toBe(defaultConfig.max_requests - 1);
    });
  });
});

describe('createRateLimiter', () => {
  it('should return a RateLimiter instance', () => {
    const limiter = createRateLimiter();
    expect(limiter).toBeInstanceOf(RateLimiter);
  });

  it('should accept options parameter', () => {
    const limiter = createRateLimiter(undefined);
    expect(limiter).toBeInstanceOf(RateLimiter);
  });
});
