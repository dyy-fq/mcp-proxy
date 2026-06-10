import { describe, it, expect } from '@jest/globals';
import {
  ProxyError,
  ConfigurationError,
  AuthenticationError,
  AuthorizationError,
  ValidationError,
  RateLimitError,
  CircuitBreakerError,
  ServiceUnavailableError,
  TimeoutError,
  ToolNotFoundError,
  ServiceNotFoundError,
  UpstreamError,
  isProxyError,
  toProxyError,
} from '../../../src/utils/errors.js';

describe('ProxyError', () => {
  it('should set message, code, statusCode, and details', () => {
    const err = new ProxyError('test msg', 'TEST_CODE', 418, { key: 'val' });
    expect(err.message).toBe('test msg');
    expect(err.code).toBe('TEST_CODE');
    expect(err.statusCode).toBe(418);
    expect(err.details).toEqual({ key: 'val' });
    expect(err.name).toBe('ProxyError');
  });

  it('should default statusCode to 500', () => {
    const err = new ProxyError('msg', 'CODE');
    expect(err.statusCode).toBe(500);
  });

  it('should be an instance of Error', () => {
    const err = new ProxyError('msg', 'CODE');
    expect(err).toBeInstanceOf(Error);
  });
});

describe('ConfigurationError', () => {
  it('should have correct code and statusCode', () => {
    const err = new ConfigurationError('bad config');
    expect(err.code).toBe('CONFIGURATION_ERROR');
    expect(err.statusCode).toBe(500);
    expect(err.message).toBe('bad config');
    expect(err.name).toBe('ConfigurationError');
  });

  it('should accept details', () => {
    const err = new ConfigurationError('bad config', { field: 'port' });
    expect(err.details).toEqual({ field: 'port' });
  });
});

describe('AuthenticationError', () => {
  it('should have correct code and statusCode', () => {
    const err = new AuthenticationError('invalid token');
    expect(err.code).toBe('AUTHENTICATION_ERROR');
    expect(err.statusCode).toBe(401);
  });
});

describe('AuthorizationError', () => {
  it('should have correct code and statusCode', () => {
    const err = new AuthorizationError('forbidden');
    expect(err.code).toBe('AUTHORIZATION_ERROR');
    expect(err.statusCode).toBe(403);
  });
});

describe('ValidationError', () => {
  it('should have correct code and statusCode', () => {
    const err = new ValidationError('invalid input');
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.statusCode).toBe(400);
  });

  it('should store errors array', () => {
    const errors = [{ field: 'name', message: 'required' }];
    const err = new ValidationError('invalid input', errors);
    expect(err.errors).toEqual(errors);
  });

  it('should default errors to empty array', () => {
    const err = new ValidationError('invalid');
    expect(err.errors).toEqual([]);
  });
});

describe('RateLimitError', () => {
  it('should have correct code and statusCode', () => {
    const err = new RateLimitError();
    expect(err.code).toBe('RATE_LIMIT_ERROR');
    expect(err.statusCode).toBe(429);
    expect(err.message).toBe('Rate limit exceeded');
  });

  it('should store retryAfter', () => {
    const err = new RateLimitError('too fast', 30);
    expect(err.retryAfter).toBe(30);
    expect(err.details).toEqual({ retryAfter: 30 });
  });

  it('should accept custom message', () => {
    const err = new RateLimitError('slow down');
    expect(err.message).toBe('slow down');
  });
});

describe('CircuitBreakerError', () => {
  it('should have correct code and statusCode', () => {
    const err = new CircuitBreakerError();
    expect(err.code).toBe('CIRCUIT_BREAKER_ERROR');
    expect(err.statusCode).toBe(503);
    expect(err.message).toBe('Service temporarily unavailable');
  });
});

describe('ServiceUnavailableError', () => {
  it('should have correct code and statusCode', () => {
    const err = new ServiceUnavailableError('down for maintenance');
    expect(err.code).toBe('SERVICE_UNAVAILABLE');
    expect(err.statusCode).toBe(503);
  });
});

describe('TimeoutError', () => {
  it('should have correct code and statusCode', () => {
    const err = new TimeoutError();
    expect(err.code).toBe('TIMEOUT_ERROR');
    expect(err.statusCode).toBe(504);
    expect(err.message).toBe('Request timeout');
  });

  it('should accept custom message', () => {
    const err = new TimeoutError('gateway timeout');
    expect(err.message).toBe('gateway timeout');
  });
});

describe('ToolNotFoundError', () => {
  it('should have correct code, statusCode, and message', () => {
    const err = new ToolNotFoundError('svc.get_user');
    expect(err.code).toBe('TOOL_NOT_FOUND');
    expect(err.statusCode).toBe(404);
    expect(err.message).toBe('Tool not found: svc.get_user');
    expect(err.details).toEqual({ toolName: 'svc.get_user' });
  });
});

describe('ServiceNotFoundError', () => {
  it('should have correct code, statusCode, and message', () => {
    const err = new ServiceNotFoundError('payment_service');
    expect(err.code).toBe('SERVICE_NOT_FOUND');
    expect(err.statusCode).toBe(404);
    expect(err.message).toBe('Service not found: payment_service');
    expect(err.details).toEqual({ serviceName: 'payment_service' });
  });
});

describe('UpstreamError', () => {
  it('should use the provided statusCode', () => {
    const err = new UpstreamError('bad gateway', 502, { body: 'error' });
    expect(err.code).toBe('UPSTREAM_ERROR');
    expect(err.statusCode).toBe(502);
    expect(err.response).toEqual({ body: 'error' });
  });
});

describe('isProxyError', () => {
  it('should return true for ProxyError instances', () => {
    expect(isProxyError(new ProxyError('x', 'X'))).toBe(true);
  });

  it('should return true for subclass instances', () => {
    expect(isProxyError(new RateLimitError())).toBe(true);
    expect(isProxyError(new ToolNotFoundError('t'))).toBe(true);
  });

  it('should return false for regular errors', () => {
    expect(isProxyError(new Error('x'))).toBe(false);
  });

  it('should return false for non-error values', () => {
    expect(isProxyError(null)).toBe(false);
    expect(isProxyError(undefined)).toBe(false);
    expect(isProxyError('string')).toBe(false);
    expect(isProxyError(42)).toBe(false);
  });
});

describe('toProxyError', () => {
  it('should return ProxyError as-is', () => {
    const original = new RateLimitError('limit hit', 10);
    expect(toProxyError(original)).toBe(original);
  });

  it('should wrap a regular Error', () => {
    const err = new TypeError('cannot read property');
    const proxy = toProxyError(err);
    expect(proxy).toBeInstanceOf(ProxyError);
    expect(proxy.message).toBe('cannot read property');
    expect(proxy.code).toBe('INTERNAL_ERROR');
    expect(proxy.statusCode).toBe(500);
  });

  it('should wrap a non-Error value', () => {
    const proxy = toProxyError('string error');
    expect(proxy).toBeInstanceOf(ProxyError);
    expect(proxy.message).toBe('An unknown error occurred');
    expect(proxy.code).toBe('UNKNOWN_ERROR');
    expect(proxy.details).toEqual({ error: 'string error' });
  });

  it('should wrap null', () => {
    const proxy = toProxyError(null);
    expect(proxy.code).toBe('UNKNOWN_ERROR');
  });
});
