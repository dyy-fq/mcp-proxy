/**
 * Access control middleware - RBAC implementation
 */

import { AccessControlConfig, UserContext } from '../types/config.js';
import { AuthorizationError } from '../utils/errors.js';
import { logAccessDenied, logger } from '../utils/logger.js';

/**
 * Access control result
 */
export interface AccessControlResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Access controller class
 */
export class AccessController {
  /**
   * Check if user has access to a resource
   */
  checkAccess(
    user: UserContext | undefined,
    config: AccessControlConfig,
    _resourceName: string
  ): AccessControlResult {
    // If access control is disabled, allow access
    if (!config.enabled) {
      return { allowed: true };
    }

    // If no user context provided, deny access
    if (!user) {
      return {
        allowed: false,
        reason: 'No user context provided',
      };
    }

    // Check roles
    if (config.allowed_roles && config.allowed_roles.length > 0) {
      const hasRole = user.roles.some((role) => config.allowed_roles!.includes(role));

      if (!hasRole) {
        return {
          allowed: false,
          reason: `User does not have required role. Required: ${config.allowed_roles.join(', ')}`,
        };
      }
    }

    // Check permissions
    if (config.required_permissions && config.required_permissions.length > 0) {
      const missingPermissions = config.required_permissions.filter(
        (perm) => !user.permissions.includes(perm)
      );

      if (missingPermissions.length > 0) {
        return {
          allowed: false,
          reason: `User missing required permissions: ${missingPermissions.join(', ')}`,
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Assert access or throw error
   */
  assertAccess(
    user: UserContext | undefined,
    config: AccessControlConfig,
    serviceName: string,
    toolName: string
  ): void {
    const result = this.checkAccess(user, config, `${serviceName}.${toolName}`);

    if (!result.allowed) {
      const userId = user?.id || 'anonymous';
      
      logAccessDenied(serviceName, toolName, userId, result.reason || 'Access denied');

      throw new AuthorizationError(
        result.reason || 'Access denied',
        {
          service: serviceName,
          tool: toolName,
          userId,
          userRoles: user?.roles,
          userPermissions: user?.permissions,
        }
      );
    }

    logger.debug('Access granted', {
      service: serviceName,
      tool: toolName,
      userId: user?.id,
    });
  }

  /**
   * Create user context from request metadata
   */
  createUserContext(metadata?: Record<string, unknown>): UserContext | undefined {
    if (!metadata) {
      return undefined;
    }

    // Extract user information from metadata
    const userId = metadata.userId as string | undefined;
    const roles = metadata.roles as string[] | undefined;
    const permissions = metadata.permissions as string[] | undefined;

    if (!userId) {
      return undefined;
    }

    return {
      id: userId,
      roles: roles || [],
      permissions: permissions || [],
      metadata,
    };
  }
}

/**
 * Singleton instance
 */
export const accessController = new AccessController();
