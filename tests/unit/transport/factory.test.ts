import { describe, it, expect, jest } from '@jest/globals';
import {
  createTransport,
  validateTransportConfig,
  getDefaultTransportConfig,
} from '../../../src/transport/factory.js';
import { StdioTransport } from '../../../src/transport/stdio-transport.js';
import { HTTPTransport } from '../../../src/transport/http-transport.js';

jest.mock('../../../src/utils/logger.js', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../../src/transport/stdio-transport.js', () => ({
  StdioTransport: jest.fn().mockImplementation(() => ({ type: 'stdio-mock' })),
}));

jest.mock('../../../src/transport/http-transport.js', () => ({
  HTTPTransport: jest.fn().mockImplementation(() => ({ type: 'http-mock' })),
}));

describe('createTransport', () => {
  it('should create StdioTransport for stdio type', () => {
    const config = { type: 'stdio' as const, options: {} };
    const transport = createTransport(config);
    expect(StdioTransport).toHaveBeenCalledWith(config);
    expect((transport as any).type).toBe('stdio-mock');
  });

  it('should create HTTPTransport for http type', () => {
    const config = { type: 'http' as const, options: { host: '0.0.0.0', port: 3000 } };
    const transport = createTransport(config);
    expect(HTTPTransport).toHaveBeenCalledWith(config, undefined);
    expect((transport as any).type).toBe('http-mock');
  });

  it('should pass engine to HTTPTransport', () => {
    const config = { type: 'http' as const, options: { host: '0.0.0.0', port: 3000 } };
    const mockEngine = { createServer: jest.fn() } as any;
    createTransport(config, mockEngine);
    expect(HTTPTransport).toHaveBeenCalledWith(config, mockEngine);
  });
});

describe('validateTransportConfig', () => {
  it('should pass for valid stdio config', () => {
    const config = { type: 'stdio' as const, options: {} };
    expect(validateTransportConfig(config)).toBe(true);
  });

  it('should pass for valid http config', () => {
    const config = { type: 'http' as const, options: { host: '0.0.0.0', port: 3000 } };
    expect(validateTransportConfig(config)).toBe(true);
  });

  it('should throw when type is missing', () => {
    const config = { options: {} } as any;
    expect(() => validateTransportConfig(config)).toThrow('Transport type is required');
  });

  it('should throw when options is missing', () => {
    const config = { type: 'stdio' } as any;
    expect(() => validateTransportConfig(config)).toThrow('Transport options are required');
  });

  it('should throw when http config missing host', () => {
    const config = { type: 'http' as const, options: { port: 3000 } } as any;
    expect(() => validateTransportConfig(config)).toThrow('requires host option');
  });

  it('should throw when http config missing port', () => {
    const config = { type: 'http' as const, options: { host: '0.0.0.0' } } as any;
    expect(() => validateTransportConfig(config)).toThrow('requires port option');
  });

  it('should throw for unknown transport type', () => {
    const config = { type: 'websocket', options: {} } as any;
    expect(() => validateTransportConfig(config)).toThrow('Unknown transport type');
  });
});

describe('getDefaultTransportConfig', () => {
  it('should return default stdio config', () => {
    const config = getDefaultTransportConfig('stdio');
    expect(config).toEqual({ type: 'stdio', options: {} });
  });

  it('should return default http config with expected defaults', () => {
    const config = getDefaultTransportConfig('http');
    expect(config.type).toBe('http');
    expect((config as any).options.host).toBe('0.0.0.0');
    expect((config as any).options.port).toBe(3000);
    expect((config as any).options.path).toBe('/mcp');
    expect((config as any).options.cors.enabled).toBe(true);
    expect((config as any).options.timeout).toBe(30000);
  });

  it('should throw for unknown type', () => {
    expect(() => getDefaultTransportConfig('websocket' as any)).toThrow('Unknown transport type');
  });
});
