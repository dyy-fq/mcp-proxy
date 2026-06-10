/**
 * Unit tests for RestClient.ping method
 */

import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import axios from 'axios';
import { RestClient } from '../../../src/rest/client.js';
import { ServiceConfig } from '../../../src/types/config.js';

jest.mock('axios');
jest.mock('../../../src/utils/logger.js', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
  logCircuitBreakerEvent: jest.fn(),
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;

function createServiceConfig(overrides: Partial<ServiceConfig> = {}): ServiceConfig {
  return {
    name: 'ping-test-service',
    description: 'Service for ping tests',
    base_url: 'https://api.example.com',
    tools: [],
    ...overrides,
  };
}

describe('RestClient.ping', () => {
  let mockAxiosInstance: any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAxiosInstance = {
      request: jest.fn(),
    };
    mockedAxios.create.mockReturnValue(mockAxiosInstance as any);
  });

  it('should return response time in ms on success', async () => {
    mockAxiosInstance.request.mockImplementation(() => {
      return new Promise((resolve) => {
        setTimeout(() => resolve({ status: 200, data: 'ok' }), 10);
      });
    });

    const client = new RestClient(createServiceConfig());
    const responseTime = await client.ping('/health');

    expect(responseTime).toBeGreaterThanOrEqual(0);
    expect(mockAxiosInstance.request).toHaveBeenCalledWith({
      method: 'GET',
      url: '/health',
      timeout: 5000,
    });
  });

  it('should use custom timeout when provided', async () => {
    mockAxiosInstance.request.mockResolvedValue({ status: 200 });

    const client = new RestClient(createServiceConfig());
    await client.ping('/status', 10000);

    expect(mockAxiosInstance.request).toHaveBeenCalledWith({
      method: 'GET',
      url: '/status',
      timeout: 10000,
    });
  });

  it('should use default 5000ms timeout when not specified', async () => {
    mockAxiosInstance.request.mockResolvedValue({ status: 200 });

    const client = new RestClient(createServiceConfig());
    await client.ping('/health');

    expect(mockAxiosInstance.request).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 5000 })
    );
  });

  it('should throw when the upstream is unreachable', async () => {
    mockAxiosInstance.request.mockRejectedValue(new Error('ECONNREFUSED'));

    const client = new RestClient(createServiceConfig());

    await expect(client.ping('/health')).rejects.toThrow('ECONNREFUSED');
  });

  it('should throw on timeout', async () => {
    const timeoutError = new Error('timeout of 5000ms exceeded');
    (timeoutError as any).code = 'ECONNABORTED';
    mockAxiosInstance.request.mockRejectedValue(timeoutError);

    const client = new RestClient(createServiceConfig());

    await expect(client.ping('/health', 5000)).rejects.toThrow('timeout');
  });

  it('should throw on HTTP error responses (e.g. 503)', async () => {
    const httpError = new Error('Request failed with status code 503');
    (httpError as any).response = { status: 503, data: 'Service Unavailable' };
    mockAxiosInstance.request.mockRejectedValue(httpError);

    const client = new RestClient(createServiceConfig());

    await expect(client.ping('/health')).rejects.toThrow();
  });

  it('should make GET request to the specified path', async () => {
    mockAxiosInstance.request.mockResolvedValue({ status: 200 });

    const client = new RestClient(createServiceConfig());
    await client.ping('/custom/healthz');

    expect(mockAxiosInstance.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        url: '/custom/healthz',
      })
    );
  });
});
