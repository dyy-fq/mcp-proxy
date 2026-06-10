/**
 * Unit tests for configuration schema validation
 */

import { describe, it, expect } from '@jest/globals';
import { validateConfig, validateConfigSafe } from '../../../src/config/schema.js';

describe('Configuration Schema Validation', () => {
  describe('validateConfig', () => {
    it('should validate a valid configuration', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'test_service',
            description: 'Test service',
            base_url: 'https://api.example.com',
            tools: [
              {
                name: 'test_tool',
                description: 'Test tool',
                method: 'GET',
                path: '/test',
              },
            ],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
    });

    it('should reject configuration without version', () => {
      const config = {
        services: [],
      };

      expect(() => validateConfig(config)).toThrow();
    });

    it('should reject configuration without services', () => {
      const config = {
        version: '1.0',
      };

      expect(() => validateConfig(config)).toThrow();
    });

    it('should validate service with authentication', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'auth_service',
            description: 'Service with auth',
            base_url: 'https://api.example.com',
            auth: {
              type: 'bearer',
              config: {
                token_env: 'API_TOKEN',
              },
            },
            tools: [],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
    });

    it('should validate service with circuit breaker', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'cb_service',
            description: 'Service with circuit breaker',
            base_url: 'https://api.example.com',
            circuit_breaker: {
              enabled: true,
              timeout: 3000,
              error_threshold: 50,
              reset_timeout: 30000,
              volume_threshold: 10,
            },
            tools: [],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
    });

    it('should validate service with rate limiting', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'rl_service',
            description: 'Service with rate limiting',
            base_url: 'https://api.example.com',
            rate_limit: {
              enabled: true,
              max_requests: 100,
              window: 60000,
              strategy: 'sliding_window',
            },
            tools: [],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
    });

    it('should validate service with health_check', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'hc_service',
            description: 'Service with health check',
            base_url: 'https://api.example.com',
            health_check: {
              path: '/health',
              interval_ms: 30000,
            },
            tools: [],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
      const result = validateConfig(config);
      expect(result.services[0].health_check).toEqual({ path: '/health', interval_ms: 30000 });
    });

    it('should validate service with health_check without optional interval_ms', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'hc_service',
            description: 'Service with health check',
            base_url: 'https://api.example.com',
            health_check: {
              path: '/status',
            },
            tools: [],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
      const result = validateConfig(config);
      expect(result.services[0].health_check).toEqual({ path: '/status' });
    });

    it('should reject health_check with missing path', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'hc_service',
            description: 'Service with health check',
            base_url: 'https://api.example.com',
            health_check: {
              interval_ms: 30000,
            },
            tools: [],
          },
        ],
      };

      expect(() => validateConfig(config)).toThrow();
    });

    it('should validate tool with parameters', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'param_service',
            description: 'Service with parameters',
            base_url: 'https://api.example.com',
            tools: [
              {
                name: 'get_user',
                description: 'Get user by ID',
                method: 'GET',
                path: '/{user_id}',
                parameters: [
                  {
                    name: 'user_id',
                    type: 'string',
                    required: true,
                    description: 'User ID',
                    validation: {
                      pattern: '^[a-zA-Z0-9]+$',
                      min_length: 1,
                      max_length: 50,
                    },
                  },
                ],
              },
            ],
          },
        ],
      };

      expect(() => validateConfig(config)).not.toThrow();
    });
  });

  describe('validateConfigSafe', () => {
    it('should return success for valid config', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'test_service',
            description: 'Test',
            base_url: 'https://api.example.com',
            tools: [],
          },
        ],
      };

      const result = validateConfigSafe(config);
      expect(result.success).toBe(true);
    });

    it('should return error details for invalid config', () => {
      const config = {
        version: '1.0',
        services: [
          {
            name: 'test_service',
            // missing description
            base_url: 'not-a-url',
            tools: [],
          },
        ],
      };

      const result = validateConfigSafe(config);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.errors.length).toBeGreaterThan(0);
      }
    });
  });
});
