/**
 * Structured logging utility using Winston
 */

import winston from 'winston';

const logLevel = process.env.LOG_LEVEL || 'info';

/**
 * Custom log format
 */
const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.json()
);

/**
 * Console format for development
 */
const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let msg = `${timestamp} [${level}]: ${message}`;
    if (Object.keys(meta).length > 0) {
      msg += ` ${JSON.stringify(meta)}`;
    }
    return msg;
  })
);

/**
 * Create logger instance
 *
 * In stdio transport mode, all console output MUST go to stderr because
 * stdout is reserved for JSON-RPC protocol messages.
 */
export const logger = winston.createLogger({
  level: logLevel,
  format: logFormat,
  defaultMeta: { service: 'mcp-proxy' },
  transports: [
    // Console transport — writes to stderr to avoid corrupting stdio JSON-RPC stream
    new winston.transports.Console({
      format: process.env.NODE_ENV === 'production' ? logFormat : consoleFormat,
      stderrLevels: ['error', 'warn', 'info', 'debug'],
    }),
    // File transport for errors
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
    // File transport for all logs
    new winston.transports.File({
      filename: 'logs/combined.log',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
  ],
});

/**
 * Create child logger with additional context
 */
export function createLogger(context: Record<string, unknown>) {
  return logger.child(context);
}

/**
 * Log request
 */
export function logRequest(
  requestId: string,
  method: string,
  path: string,
  params?: unknown
) {
  logger.info('Request received', {
    requestId,
    method,
    path,
    params,
  });
}

/**
 * Log response
 */
export function logResponse(
  requestId: string,
  statusCode: number,
  duration: number
) {
  logger.info('Response sent', {
    requestId,
    statusCode,
    duration,
  });
}

/**
 * Log error
 */
export function logError(
  requestId: string,
  error: Error,
  context?: Record<string, unknown>
) {
  logger.error('Error occurred', {
    requestId,
    error: {
      name: error.name,
      message: error.message,
      stack: error.stack,
    },
    ...context,
  });
}

/**
 * Log circuit breaker event
 */
export function logCircuitBreakerEvent(
  service: string,
  state: 'open' | 'close' | 'half-open',
  reason?: string
) {
  logger.warn('Circuit breaker state changed', {
    service,
    state,
    reason,
  });
}

/**
 * Log rate limit event
 */
export function logRateLimitExceeded(
  service: string,
  userId: string,
  limit: number
) {
  logger.warn('Rate limit exceeded', {
    service,
    userId,
    limit,
  });
}

/**
 * Log access denied event
 */
export function logAccessDenied(
  service: string,
  tool: string,
  userId: string,
  reason: string
) {
  logger.warn('Access denied', {
    service,
    tool,
    userId,
    reason,
  });
}

/**
 * Redact sensitive fields from an object for safe logging.
 * Returns a shallow copy with sensitive values replaced by '[REDACTED]'.
 */
const SENSITIVE_KEYS = /^(authorization|cookie|set-cookie|x-api-key|token|password|secret|credential|api.key|access.token|refresh.token)$/i;

export function redactObject(obj: unknown): unknown {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(redactObject);
  }

  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.test(key)) {
      redacted[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      redacted[key] = redactObject(value);
    } else {
      redacted[key] = value;
    }
  }
  return redacted;
}

export default logger;
