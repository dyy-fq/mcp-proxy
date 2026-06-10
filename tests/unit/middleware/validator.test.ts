/**
 * Unit tests for request validator
 */

import { describe, it, expect } from '@jest/globals';
import { RequestValidator } from '../../../src/middleware/validator.js';
import { ParameterConfig } from '../../../src/types/config.js';

describe('RequestValidator', () => {
  const validator = new RequestValidator();

  describe('validate', () => {
    it('should validate required parameters', () => {
      const params = { name: 'John' };
      const config: ParameterConfig[] = [
        {
          name: 'name',
          type: 'string',
          required: true,
          description: 'Name',
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should fail when required parameter is missing', () => {
      const params = {};
      const config: ParameterConfig[] = [
        {
          name: 'name',
          type: 'string',
          required: true,
          description: 'Name',
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].field).toBe('name');
    });

    it('should use default values', () => {
      const params = {};
      const config: ParameterConfig[] = [
        {
          name: 'page',
          type: 'number',
          required: false,
          description: 'Page number',
          default: 1,
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(true);
      expect(result.data?.page).toBe(1);
    });

    it('should validate string type', () => {
      const params = { name: 123 };
      const config: ParameterConfig[] = [
        {
          name: 'name',
          type: 'string',
          required: true,
          description: 'Name',
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('must be a string');
    });

    it('should validate number type', () => {
      const params = { age: 'twenty' };
      const config: ParameterConfig[] = [
        {
          name: 'age',
          type: 'number',
          required: true,
          description: 'Age',
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('must be a number');
    });

    it('should validate string length', () => {
      const params = { username: 'ab' };
      const config: ParameterConfig[] = [
        {
          name: 'username',
          type: 'string',
          required: true,
          description: 'Username',
          validation: {
            min_length: 3,
            max_length: 20,
          },
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('at least 3 characters');
    });

    it('should validate string pattern', () => {
      const params = { username: 'user@name' };
      const config: ParameterConfig[] = [
        {
          name: 'username',
          type: 'string',
          required: true,
          description: 'Username',
          validation: {
            pattern: '^[a-zA-Z0-9_]+$',
          },
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('does not match required pattern');
    });

    it('should validate email format', () => {
      const params = { email: 'invalid-email' };
      const config: ParameterConfig[] = [
        {
          name: 'email',
          type: 'string',
          required: true,
          description: 'Email',
          validation: {
            format: 'email',
          },
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('valid email');
    });

    it('should validate enum values', () => {
      const params = { status: 'invalid' };
      const config: ParameterConfig[] = [
        {
          name: 'status',
          type: 'string',
          required: true,
          description: 'Status',
          validation: {
            enum: ['active', 'inactive', 'pending'],
          },
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('must be one of');
    });

    it('should validate number range', () => {
      const params = { age: 150 };
      const config: ParameterConfig[] = [
        {
          name: 'age',
          type: 'number',
          required: true,
          description: 'Age',
          validation: {
            minimum: 0,
            maximum: 120,
          },
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('at most 120');
    });

    it('should validate multiple parameters', () => {
      const params = {
        username: 'john_doe',
        email: 'john@example.com',
        age: 25,
      };
      const config: ParameterConfig[] = [
        {
          name: 'username',
          type: 'string',
          required: true,
          description: 'Username',
          validation: { pattern: '^[a-zA-Z0-9_]+$' },
        },
        {
          name: 'email',
          type: 'string',
          required: true,
          description: 'Email',
          validation: { format: 'email' },
        },
        {
          name: 'age',
          type: 'number',
          required: true,
          description: 'Age',
          validation: { minimum: 18, maximum: 100 },
        },
      ];

      const result = validator.validate(params, config);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('assertValid', () => {
    it('should not throw for valid parameters', () => {
      const params = { name: 'John' };
      const config: ParameterConfig[] = [
        {
          name: 'name',
          type: 'string',
          required: true,
          description: 'Name',
        },
      ];

      expect(() => validator.assertValid(params, config)).not.toThrow();
    });

    it('should throw ValidationError for invalid parameters', () => {
      const params = {};
      const config: ParameterConfig[] = [
        {
          name: 'name',
          type: 'string',
          required: true,
          description: 'Name',
        },
      ];

      expect(() => validator.assertValid(params, config)).toThrow('Request validation failed');
    });
  });
});
