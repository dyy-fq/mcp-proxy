/**
 * Custom error classes for MCP Proxy Service
 */

/**
 * Base error class for all proxy errors
 */
export class ProxyError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public details?: unknown
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Configuration error
 */
export class ConfigurationError extends ProxyError {
  constructor(message: string, details?: unknown) {
    super(message, 'CONFIGURATION_ERROR', 500, details);
  }
}

/**
 * Authentication error
 */
export class AuthenticationError extends ProxyError {
  constructor(message: string, details?: unknown) {
    super(message, 'AUTHENTICATION_ERROR', 401, details);
  }
}

/**
 * Authorization/Access control error
 */
export class AuthorizationError extends ProxyError {
  constructor(message: string, details?: unknown) {
    super(message, 'AUTHORIZATION_ERROR', 403, details);
  }
}

/**
 * Validation error
 */
export class ValidationError extends ProxyError {
  constructor(message: string, public errors: unknown[] = []) {
    super(message, 'VALIDATION_ERROR', 400, { errors });
  }
}

/**
 * Rate limit exceeded error
 */
export class RateLimitError extends ProxyError {
  constructor(
    message: string = 'Rate limit exceeded',
    public retryAfter?: number
  ) {
    super(message, 'RATE_LIMIT_ERROR', 429, { retryAfter });
  }
}

/**
 * Circuit breaker error
 */
export class CircuitBreakerError extends ProxyError {
  constructor(message: string = 'Service temporarily unavailable', details?: unknown) {
    super(message, 'CIRCUIT_BREAKER_ERROR', 503, details);
  }
}

/**
 * Service unavailable error
 */
export class ServiceUnavailableError extends ProxyError {
  constructor(message: string, details?: unknown) {
    super(message, 'SERVICE_UNAVAILABLE', 503, details);
  }
}

/**
 * Timeout error
 */
export class TimeoutError extends ProxyError {
  constructor(message: string = 'Request timeout', details?: unknown) {
    super(message, 'TIMEOUT_ERROR', 504, details);
  }
}

/**
 * Tool not found error
 */
export class ToolNotFoundError extends ProxyError {
  constructor(toolName: string) {
    super(`Tool not found: ${toolName}`, 'TOOL_NOT_FOUND', 404, { toolName });
  }
}

/**
 * Service not found error
 */
export class ServiceNotFoundError extends ProxyError {
  constructor(serviceName: string) {
    super(`Service not found: ${serviceName}`, 'SERVICE_NOT_FOUND', 404, { serviceName });
  }
}

/**
 * HTTP error from upstream service
 */
export class UpstreamError extends ProxyError {
  constructor(
    message: string,
    public statusCode: number,
    public response?: unknown
  ) {
    super(message, 'UPSTREAM_ERROR', statusCode, { response });
  }
}

/**
 * Check if error is a ProxyError
 */
export function isProxyError(error: unknown): error is ProxyError {
  return error instanceof ProxyError;
}

/**
 * Convert any error to ProxyError
 */
export function toProxyError(error: unknown): ProxyError {
  if (isProxyError(error)) {
    return error;
  }

  if (error instanceof Error) {
    return new ProxyError(error.message, 'INTERNAL_ERROR', 500, {
      originalError: error.name,
      stack: error.stack,
    });
  }

  return new ProxyError(
    'An unknown error occurred',
    'UNKNOWN_ERROR',
    500,
    { error }
  );
}
