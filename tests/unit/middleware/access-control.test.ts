/**
 * Unit tests for access control
 */

import { describe, it, expect } from '@jest/globals';
import { AccessController } from '../../../src/middleware/access-control.js';
import { AccessControlConfig, UserContext } from '../../../src/types/config.js';

describe('AccessController', () => {
  const controller = new AccessController();

  describe('checkAccess', () => {
    it('should allow access when access control is disabled', () => {
      const config: AccessControlConfig = { enabled: false };
      const user: UserContext = {
        id: 'user1',
        roles: [],
        permissions: [],
      };

      const result = controller.checkAccess(user, config, 'test.tool');
      expect(result.allowed).toBe(true);
    });

    it('should deny access when no user context provided', () => {
      const config: AccessControlConfig = { enabled: true };

      const result = controller.checkAccess(undefined, config, 'test.tool');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('No user context');
    });

    it('should allow access when user has required role', () => {
      const config: AccessControlConfig = {
        enabled: true,
        allowed_roles: ['admin', 'user'],
      };
      const user: UserContext = {
        id: 'user1',
        roles: ['user'],
        permissions: [],
      };

      const result = controller.checkAccess(user, config, 'test.tool');
      expect(result.allowed).toBe(true);
    });

    it('should deny access when user lacks required role', () => {
      const config: AccessControlConfig = {
        enabled: true,
        allowed_roles: ['admin'],
      };
      const user: UserContext = {
        id: 'user1',
        roles: ['user'],
        permissions: [],
      };

      const result = controller.checkAccess(user, config, 'test.tool');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('does not have required role');
    });

    it('should allow access when user has required permissions', () => {
      const config: AccessControlConfig = {
        enabled: true,
        required_permissions: ['read:users', 'write:users'],
      };
      const user: UserContext = {
        id: 'user1',
        roles: [],
        permissions: ['read:users', 'write:users', 'delete:users'],
      };

      const result = controller.checkAccess(user, config, 'test.tool');
      expect(result.allowed).toBe(true);
    });

    it('should deny access when user lacks required permissions', () => {
      const config: AccessControlConfig = {
        enabled: true,
        required_permissions: ['read:users', 'write:users'],
      };
      const user: UserContext = {
        id: 'user1',
        roles: [],
        permissions: ['read:users'],
      };

      const result = controller.checkAccess(user, config, 'test.tool');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('missing required permissions');
    });

    it('should check both roles and permissions', () => {
      const config: AccessControlConfig = {
        enabled: true,
        allowed_roles: ['admin'],
        required_permissions: ['read:users'],
      };
      const user: UserContext = {
        id: 'user1',
        roles: ['admin'],
        permissions: ['read:users'],
      };

      const result = controller.checkAccess(user, config, 'test.tool');
      expect(result.allowed).toBe(true);
    });
  });

  describe('assertAccess', () => {
    it('should not throw when access is allowed', () => {
      const config: AccessControlConfig = { enabled: false };
      const user: UserContext = {
        id: 'user1',
        roles: [],
        permissions: [],
      };

      expect(() =>
        controller.assertAccess(user, config, 'test_service', 'test_tool')
      ).not.toThrow();
    });

    it('should throw AuthorizationError when access is denied', () => {
      const config: AccessControlConfig = {
        enabled: true,
        allowed_roles: ['admin'],
      };
      const user: UserContext = {
        id: 'user1',
        roles: ['user'],
        permissions: [],
      };

      expect(() =>
        controller.assertAccess(user, config, 'test_service', 'test_tool')
      ).toThrow('does not have required role');
    });
  });

  describe('createUserContext', () => {
    it('should create user context from metadata', () => {
      const metadata = {
        userId: 'user123',
        roles: ['admin', 'user'],
        permissions: ['read:all', 'write:all'],
      };

      const context = controller.createUserContext(metadata);
      expect(context).toBeDefined();
      expect(context?.id).toBe('user123');
      expect(context?.roles).toEqual(['admin', 'user']);
      expect(context?.permissions).toEqual(['read:all', 'write:all']);
    });

    it('should return undefined when no metadata provided', () => {
      const context = controller.createUserContext(undefined);
      expect(context).toBeUndefined();
    });

    it('should return undefined when userId is missing', () => {
      const metadata = {
        roles: ['admin'],
      };

      const context = controller.createUserContext(metadata);
      expect(context).toBeUndefined();
    });

    it('should use empty arrays for missing roles/permissions', () => {
      const metadata = {
        userId: 'user123',
      };

      const context = controller.createUserContext(metadata);
      expect(context).toBeDefined();
      expect(context?.roles).toEqual([]);
      expect(context?.permissions).toEqual([]);
    });
  });
});
