/**
 * Unit tests for MCPEngine.buildRequestBody template substitution
 * Verifies JSON injection prevention via proper escaping
 */

import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { MCPEngine } from '../../../src/core/mcp-engine.js';
import { ProxyConfig } from '../../../src/types/config.js';

// Mock all heavy dependencies
jest.mock('../../../src/utils/logger.js', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
  logRequest: jest.fn(),
  logResponse: jest.fn(),
  logError: jest.fn(),
}));

jest.mock('../../../src/server/tool-registry.js', () => ({
  toolRegistry: {
    registerServices: jest.fn(),
    getToolCount: jest.fn().mockReturnValue(0),
    toMCPToolDefinitions: jest.fn().mockReturnValue([]),
    getTool: jest.fn(),
  },
}));

jest.mock('../../../src/auth/manager.js', () => ({
  authManager: { authenticate: jest.fn() },
}));

jest.mock('../../../src/middleware/access-control.js', () => ({
  accessController: { createUserContext: jest.fn(), assertAccess: jest.fn() },
}));

jest.mock('../../../src/middleware/rate-limiter.js', () => ({
  createRateLimiter: jest.fn().mockReturnValue({ assertLimit: jest.fn() }),
}));

jest.mock('../../../src/middleware/validator.js', () => ({
  requestValidator: { assertValid: jest.fn() },
}));

jest.mock('../../../src/rest/client.js', () => ({
  createRestClient: jest.fn().mockReturnValue({}),
}));

jest.mock('../../../src/rest/transformer.js', () => ({
  responseTransformer: { transform: jest.fn() },
}));

jest.mock('../../../src/monitoring/metrics.js', () => ({
  metricsCollector: {
    recordRequest: jest.fn(),
    recordRequestDuration: jest.fn(),
    recordRequestError: jest.fn(),
    recordToolExecution: jest.fn(),
    recordToolExecutionDuration: jest.fn(),
  },
}));

describe('MCPEngine.buildRequestBody', () => {
  let engine: MCPEngine;
  let buildRequestBody: (template: string | undefined, args: Record<string, unknown>) => unknown;

  beforeEach(() => {
    const config: ProxyConfig = { version: '1.0', services: [] };
    engine = new MCPEngine(config);
    // Access private method for unit testing
    buildRequestBody = (engine as any).buildRequestBody.bind(engine);
  });

  it('should return args directly when template is undefined', () => {
    const args = { name: 'Alice', age: 30 };
    expect(buildRequestBody(undefined, args)).toEqual(args);
  });

  it('should substitute simple string values', () => {
    const template = '{"username": "{{name}}", "active": true}';
    const result = buildRequestBody(template, { name: 'Alice' });
    expect(result).toEqual({ username: 'Alice', active: true });
  });

  it('should substitute multiple parameters', () => {
    const template = '{"first": "{{first}}", "last": "{{last}}"}';
    const result = buildRequestBody(template, { first: 'Jane', last: 'Doe' });
    expect(result).toEqual({ first: 'Jane', last: 'Doe' });
  });

  it('should escape double quotes to prevent JSON injection', () => {
    const template = '{"query": "{{input}}"}';
    const result = buildRequestBody(template, { input: 'value with "quotes"' });
    expect(result).toEqual({ query: 'value with "quotes"' });
  });

  it('should escape backslashes', () => {
    const template = '{"path": "{{input}}"}';
    const result = buildRequestBody(template, { input: 'C:\\Users\\test' });
    expect(result).toEqual({ path: 'C:\\Users\\test' });
  });

  it('should neutralize JSON injection attempt via key injection', () => {
    const template = '{"message": "{{input}}"}';
    const malicious = 'hello", "admin": true, "x": "y';
    const result = buildRequestBody(template, { input: malicious });

    // The result must be valid JSON with the injection neutralized
    expect(result).toEqual({ message: malicious });
    // Verify admin key was NOT injected
    expect((result as any).admin).toBeUndefined();
  });

  it('should neutralize nested object injection', () => {
    const template = '{"data": "{{input}}"}';
    const malicious = '", "evil": {"nested": true}, "z": "';
    const result = buildRequestBody(template, { input: malicious });

    expect(result).toEqual({ data: malicious });
    expect((result as any).evil).toBeUndefined();
  });

  it('should escape newlines and control characters', () => {
    const template = '{"text": "{{input}}"}';
    const result = buildRequestBody(template, { input: 'line1\nline2\ttab' });
    expect(result).toEqual({ text: 'line1\nline2\ttab' });
  });

  it('should handle numeric values by converting to string', () => {
    const template = '{"count": "{{num}}"}';
    const result = buildRequestBody(template, { num: 42 });
    expect(result).toEqual({ count: '42' });
  });

  it('should replace all occurrences of the same placeholder', () => {
    const template = '{"a": "{{val}}", "b": "{{val}}"}';
    const result = buildRequestBody(template, { val: 'test' });
    expect(result).toEqual({ a: 'test', b: 'test' });
  });

  it('should replace $timestamp special variable', () => {
    const template = '{"created_at": "{{$timestamp}}"}';
    const result = buildRequestBody(template, {}) as any;
    expect(new Date(result.created_at).getTime()).not.toBeNaN();
  });

  it('should replace $date special variable', () => {
    const template = '{"date": "{{$date}}"}';
    const result = buildRequestBody(template, {}) as any;
    expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('should replace $uuid special variable', () => {
    const template = '{"id": "{{$uuid}}"}';
    const result = buildRequestBody(template, {}) as any;
    expect(result.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('should return raw string when template is not valid JSON', () => {
    const template = 'plain text with {{name}}';
    const result = buildRequestBody(template, { name: 'Bob' });
    expect(result).toBe('plain text with Bob');
  });
});
