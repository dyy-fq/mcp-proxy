import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { ToolRegistry } from '../../../src/server/tool-registry.js';
import { ToolNotFoundError, ServiceNotFoundError } from '../../../src/utils/errors.js';
import { ServiceConfig } from '../../../src/types/config.js';

jest.mock('../../../src/utils/logger.js', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

function makeService(name: string, tools: any[] = []): ServiceConfig {
  return {
    name,
    base_url: `https://${name}.example.com`,
    tools: tools.map((t) => ({
      name: t.name || 'default_tool',
      method: t.method || 'GET',
      path: t.path || '/test',
      description: t.description || 'A test tool',
      parameters: t.parameters,
      ...t,
    })),
  } as ServiceConfig;
}

describe('ToolRegistry', () => {
  let registry: ToolRegistry;

  beforeEach(() => {
    registry = new ToolRegistry();
  });

  describe('registerService', () => {
    it('should register a service and its tools', () => {
      const svc = makeService('user_service', [
        { name: 'get_user' },
        { name: 'create_user' },
      ]);
      registry.registerService(svc);

      expect(registry.hasService('user_service')).toBe(true);
      expect(registry.hasTool('user_service.get_user')).toBe(true);
      expect(registry.hasTool('user_service.create_user')).toBe(true);
      expect(registry.getToolCount()).toBe(2);
      expect(registry.getServiceCount()).toBe(1);
    });
  });

  describe('registerServices', () => {
    it('should register multiple services', () => {
      const services = [
        makeService('svc1', [{ name: 'tool_a' }]),
        makeService('svc2', [{ name: 'tool_b' }, { name: 'tool_c' }]),
      ];
      registry.registerServices(services);

      expect(registry.getServiceCount()).toBe(2);
      expect(registry.getToolCount()).toBe(3);
    });
  });

  describe('getTool', () => {
    it('should return RegisteredTool with service reference', () => {
      const svc = makeService('svc', [{ name: 'my_tool', description: 'does stuff' }]);
      registry.registerService(svc);

      const result = registry.getTool('svc.my_tool');
      expect(result.fullName).toBe('svc.my_tool');
      expect(result.service.name).toBe('svc');
      expect(result.tool.name).toBe('my_tool');
    });

    it('should throw ToolNotFoundError for unknown tool', () => {
      expect(() => registry.getTool('svc.nonexistent')).toThrow(ToolNotFoundError);
    });
  });

  describe('getService', () => {
    it('should return service config', () => {
      const svc = makeService('payment', [{ name: 'charge' }]);
      registry.registerService(svc);

      const result = registry.getService('payment');
      expect(result.name).toBe('payment');
    });

    it('should throw ServiceNotFoundError for unknown service', () => {
      expect(() => registry.getService('unknown')).toThrow(ServiceNotFoundError);
    });
  });

  describe('getServiceTools', () => {
    it('should return only tools for the specified service', () => {
      registry.registerServices([
        makeService('svc1', [{ name: 'a' }, { name: 'b' }]),
        makeService('svc2', [{ name: 'c' }]),
      ]);

      const tools = registry.getServiceTools('svc1');
      expect(tools).toHaveLength(2);
      expect(tools.every((t) => t.service.name === 'svc1')).toBe(true);
    });

    it('should return empty array for service with no matching tools', () => {
      const tools = registry.getServiceTools('nonexistent');
      expect(tools).toEqual([]);
    });
  });

  describe('getAllTools / getAllServices', () => {
    it('should return all registered tools', () => {
      registry.registerServices([
        makeService('s1', [{ name: 't1' }]),
        makeService('s2', [{ name: 't2' }]),
      ]);
      expect(registry.getAllTools()).toHaveLength(2);
    });

    it('should return all registered services', () => {
      registry.registerServices([
        makeService('s1', [{ name: 't1' }]),
        makeService('s2', [{ name: 't2' }]),
      ]);
      expect(registry.getAllServices()).toHaveLength(2);
    });
  });

  describe('clear', () => {
    it('should remove all registrations', () => {
      registry.registerService(makeService('svc', [{ name: 'tool' }]));
      expect(registry.getToolCount()).toBe(1);

      registry.clear();
      expect(registry.getToolCount()).toBe(0);
      expect(registry.getServiceCount()).toBe(0);
      expect(registry.hasTool('svc.tool')).toBe(false);
      expect(registry.hasService('svc')).toBe(false);
    });
  });

  describe('getToolNames', () => {
    it('should return full names of all tools', () => {
      registry.registerServices([
        makeService('s1', [{ name: 'a' }]),
        makeService('s2', [{ name: 'b' }]),
      ]);
      const names = registry.getToolNames();
      expect(names).toContain('s1.a');
      expect(names).toContain('s2.b');
    });
  });

  describe('toMCPToolDefinition', () => {
    it('should generate correct MCP format', () => {
      const svc = makeService('api', [
        {
          name: 'search',
          description: 'Search items',
          parameters: [
            {
              name: 'query',
              type: 'string',
              description: 'Search query',
              required: true,
            },
            {
              name: 'limit',
              type: 'number',
              description: 'Max results',
              required: false,
              validation: { minimum: 1, maximum: 100 },
            },
          ],
        },
      ]);
      registry.registerService(svc);

      const tool = registry.getTool('api.search');
      const def = registry.toMCPToolDefinition(tool);

      expect(def.name).toBe('api.search');
      expect(def.description).toBe('Search items (Service: api)');
      expect(def.inputSchema.type).toBe('object');
      expect((def.inputSchema.properties as any).query).toEqual({
        type: 'string',
        description: 'Search query',
      });
      expect((def.inputSchema.properties as any).limit).toEqual({
        type: 'number',
        description: 'Max results',
        minimum: 1,
        maximum: 100,
      });
      expect(def.inputSchema.required).toEqual(['query']);
    });

    it('should handle tool with no parameters', () => {
      const svc = makeService('api', [{ name: 'ping', description: 'Ping' }]);
      registry.registerService(svc);

      const tool = registry.getTool('api.ping');
      const def = registry.toMCPToolDefinition(tool);

      expect(def.inputSchema.properties).toEqual({});
      expect(def.inputSchema.required).toEqual([]);
    });

    it('should include validation rules in schema', () => {
      const svc = makeService('api', [
        {
          name: 'create',
          description: 'Create item',
          parameters: [
            {
              name: 'email',
              type: 'string',
              description: 'Email',
              required: true,
              validation: {
                pattern: '^.+@.+$',
                format: 'email',
                min_length: 5,
                max_length: 100,
              },
            },
            {
              name: 'status',
              type: 'string',
              description: 'Status',
              required: false,
              validation: {
                enum: ['active', 'inactive'],
              },
            },
          ],
        },
      ]);
      registry.registerService(svc);

      const tool = registry.getTool('api.create');
      const def = registry.toMCPToolDefinition(tool);
      const emailProp = (def.inputSchema.properties as any).email;

      expect(emailProp.pattern).toBe('^.+@.+$');
      expect(emailProp.format).toBe('email');
      expect(emailProp.minLength).toBe(5);
      expect(emailProp.maxLength).toBe(100);

      const statusProp = (def.inputSchema.properties as any).status;
      expect(statusProp.enum).toEqual(['active', 'inactive']);
    });
  });

  describe('toMCPToolDefinitions', () => {
    it('should return definitions for all tools', () => {
      registry.registerServices([
        makeService('s1', [{ name: 'a', description: 'A' }]),
        makeService('s2', [{ name: 'b', description: 'B' }]),
      ]);
      const defs = registry.toMCPToolDefinitions();
      expect(defs).toHaveLength(2);
      expect(defs[0].name).toBe('s1.a');
      expect(defs[1].name).toBe('s2.b');
    });
  });
});
