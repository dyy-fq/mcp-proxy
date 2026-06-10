/**
 * Unit tests for health check system (ping and HealthChecker)
 */

import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { HealthChecker } from '../../../src/monitoring/health.js';
import { RestClient } from '../../../src/rest/client.js';
import { ProxyConfig, ServiceConfig } from '../../../src/types/config.js';

// Suppress logger output during tests
jest.mock('../../../src/utils/logger.js', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

function createServiceConfig(overrides: Partial<ServiceConfig> = {}): ServiceConfig {
  return {
    name: 'test-service',
    description: 'Test service',
    base_url: 'https://api.example.com',
    tools: [{ name: 'test_tool', description: 'A tool', method: 'GET', path: '/test' }],
    ...overrides,
  };
}

function createProxyConfig(services: ServiceConfig[]): ProxyConfig {
  return {
    version: '1.0',
    services,
  };
}

function createMockRestClient(overrides: Partial<RestClient> = {}): RestClient {
  return {
    ping: jest.fn<(path: string, timeoutMs?: number) => Promise<number>>().mockResolvedValue(42),
    getCircuitBreakerState: jest.fn<() => string | undefined>().mockReturnValue(undefined),
    getCircuitBreakerStats: jest.fn().mockReturnValue(undefined),
    request: jest.fn(),
    ...overrides,
  } as unknown as RestClient;
}

describe('HealthChecker', () => {
  let restClients: Map<string, RestClient>;

  beforeEach(() => {
    restClients = new Map();
  });

  describe('checkService via check()', () => {
    it('should report service as up when ping succeeds', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      const mockClient = createMockRestClient();
      restClients.set('test-service', mockClient);

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('healthy');
      expect(result.services['test-service'].status).toBe('up');
      expect(result.services['test-service'].response_time_ms).toBe(42);
      expect(mockClient.ping).toHaveBeenCalledWith('/health');
    });

    it('should report service as down when ping throws', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      const mockClient = createMockRestClient({
        ping: jest.fn<(path: string, timeoutMs?: number) => Promise<number>>().mockRejectedValue(new Error('Connection refused')),
      });
      restClients.set('test-service', mockClient);

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('unhealthy');
      expect(result.services['test-service'].status).toBe('down');
      expect(result.services['test-service'].error).toBe('Connection refused');
      expect(result.services['test-service'].response_time_ms).toBeUndefined();
    });

    it('should report service as up without response_time when no health_check path configured', async () => {
      const service = createServiceConfig(); // no health_check
      const config = createProxyConfig([service]);
      const mockClient = createMockRestClient();
      restClients.set('test-service', mockClient);

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('healthy');
      expect(result.services['test-service'].status).toBe('up');
      expect(result.services['test-service'].response_time_ms).toBeUndefined();
      expect(mockClient.ping).not.toHaveBeenCalled();
    });

    it('should report service as down when no health_check path and circuit breaker is open', async () => {
      const service = createServiceConfig(); // no health_check
      const config = createProxyConfig([service]);
      const mockClient = createMockRestClient({
        getCircuitBreakerState: jest.fn<() => string | undefined>().mockReturnValue('open'),
      });
      restClients.set('test-service', mockClient);

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.services['test-service'].status).toBe('down');
      expect(result.services['test-service'].circuit_breaker).toBe('open');
      expect(result.status).toBe('unhealthy');
    });

    it('should report service as down when REST client is not found', async () => {
      const service = createServiceConfig();
      const config = createProxyConfig([service]);
      // Don't add any client to the map

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('unhealthy');
      expect(result.services['test-service'].status).toBe('down');
      expect(result.services['test-service'].error).toBe('REST client not found');
    });

    it('should include circuit breaker state when available', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      const mockClient = createMockRestClient({
        getCircuitBreakerState: jest.fn<() => string | undefined>().mockReturnValue('closed'),
      });
      restClients.set('test-service', mockClient);

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.services['test-service'].circuit_breaker).toBe('closed');
    });

    it('should report degraded when circuit breaker is open but ping succeeds', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      const mockClient = createMockRestClient({
        getCircuitBreakerState: jest.fn<() => string | undefined>().mockReturnValue('open'),
      });
      restClients.set('test-service', mockClient);

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.services['test-service'].status).toBe('up');
      expect(result.services['test-service'].circuit_breaker).toBe('open');
      expect(result.status).toBe('degraded');
    });
  });

  describe('multiple services', () => {
    it('should report healthy when all services are up', async () => {
      const service1 = createServiceConfig({ name: 'svc-a', health_check: { path: '/ping' } });
      const service2 = createServiceConfig({ name: 'svc-b', health_check: { path: '/status' } });
      const config = createProxyConfig([service1, service2]);

      restClients.set('svc-a', createMockRestClient());
      restClients.set('svc-b', createMockRestClient());

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('healthy');
      expect(result.metrics.total_services).toBe(2);
      expect(result.metrics.healthy_services).toBe(2);
      expect(result.metrics.unhealthy_services).toBe(0);
    });

    it('should report unhealthy when any service is down', async () => {
      const service1 = createServiceConfig({ name: 'svc-a', health_check: { path: '/ping' } });
      const service2 = createServiceConfig({ name: 'svc-b', health_check: { path: '/status' } });
      const config = createProxyConfig([service1, service2]);

      restClients.set('svc-a', createMockRestClient());
      restClients.set('svc-b', createMockRestClient({
        ping: jest.fn<(path: string, timeoutMs?: number) => Promise<number>>().mockRejectedValue(new Error('timeout')),
      }));

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('unhealthy');
      expect(result.metrics.healthy_services).toBe(1);
      expect(result.metrics.unhealthy_services).toBe(1);
    });

    it('should report degraded when a service has open circuit breaker but no failures', async () => {
      const service1 = createServiceConfig({ name: 'svc-a', health_check: { path: '/ping' } });
      const service2 = createServiceConfig({ name: 'svc-b', health_check: { path: '/status' } });
      const config = createProxyConfig([service1, service2]);

      restClients.set('svc-a', createMockRestClient());
      restClients.set('svc-b', createMockRestClient({
        getCircuitBreakerState: jest.fn<() => string | undefined>().mockReturnValue('open'),
      }));

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.status).toBe('degraded');
      expect(result.metrics.degraded_services).toBe(1);
    });
  });

  describe('metadata', () => {
    it('should include timestamp and uptime', async () => {
      const config = createProxyConfig([createServiceConfig()]);
      restClients.set('test-service', createMockRestClient());

      const checker = new HealthChecker(config, restClients);
      const result = await checker.check();

      expect(result.timestamp).toBeDefined();
      expect(new Date(result.timestamp).getTime()).not.toBeNaN();
      expect(result.uptime_seconds).toBeGreaterThanOrEqual(0);
      expect(result.version).toBe('1.0');
    });
  });

  describe('isReady', () => {
    it('should return true when no services are unhealthy', async () => {
      const config = createProxyConfig([createServiceConfig()]);
      restClients.set('test-service', createMockRestClient());

      const checker = new HealthChecker(config, restClients);
      expect(await checker.isReady()).toBe(true);
    });

    it('should return false when a service is unhealthy', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      restClients.set('test-service', createMockRestClient({
        ping: jest.fn<(path: string, timeoutMs?: number) => Promise<number>>().mockRejectedValue(new Error('down')),
      }));

      const checker = new HealthChecker(config, restClients);
      expect(await checker.isReady()).toBe(false);
    });
  });

  describe('isAlive', () => {
    it('should always return true', () => {
      const config = createProxyConfig([]);
      const checker = new HealthChecker(config, restClients);
      expect(checker.isAlive()).toBe(true);
    });
  });

  describe('getSimpleStatus', () => {
    it('should return healthy message when all services up', async () => {
      const config = createProxyConfig([createServiceConfig()]);
      restClients.set('test-service', createMockRestClient());

      const checker = new HealthChecker(config, restClients);
      const status = await checker.getSimpleStatus();

      expect(status.status).toBe('healthy');
      expect(status.message).toBe('All systems operational');
    });

    it('should return unhealthy message when a service is down', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      restClients.set('test-service', createMockRestClient({
        ping: jest.fn<(path: string, timeoutMs?: number) => Promise<number>>().mockRejectedValue(new Error('fail')),
      }));

      const checker = new HealthChecker(config, restClients);
      const status = await checker.getSimpleStatus();

      expect(status.status).toBe('unhealthy');
      expect(status.message).toBe('System is unhealthy');
    });

    it('should return degraded message when circuit breaker is open', async () => {
      const service = createServiceConfig({ health_check: { path: '/health' } });
      const config = createProxyConfig([service]);
      restClients.set('test-service', createMockRestClient({
        getCircuitBreakerState: jest.fn<() => string | undefined>().mockReturnValue('open'),
      }));

      const checker = new HealthChecker(config, restClients);
      const status = await checker.getSimpleStatus();

      expect(status.status).toBe('degraded');
      expect(status.message).toBe('Some services are degraded');
    });
  });
});
