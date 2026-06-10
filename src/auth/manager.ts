/**
 * Authentication manager - manages different auth strategies
 */

import { AuthStrategy, AuthHeaders } from './types.js';
import { AuthConfig } from '../types/config.js';
import { ApiKeyStrategy } from './strategies/api-key.js';
import { BearerStrategy } from './strategies/bearer.js';
import { BasicStrategy } from './strategies/basic.js';
import { OAuth2Strategy } from './strategies/oauth2.js';
import { AuthenticationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Authentication manager class
 */
export class AuthManager {
  private strategies: Map<string, AuthStrategy> = new Map();

  constructor() {
    // Register built-in strategies
    this.registerStrategy(new ApiKeyStrategy());
    this.registerStrategy(new BearerStrategy());
    this.registerStrategy(new BasicStrategy());
    this.registerStrategy(new OAuth2Strategy());

    logger.debug('AuthManager initialized with built-in strategies');
  }

  /**
   * Register a custom authentication strategy
   */
  registerStrategy(strategy: AuthStrategy): void {
    this.strategies.set(strategy.type, strategy);
    logger.debug('Auth strategy registered', { type: strategy.type });
  }

  /**
   * Get authentication headers for a service
   */
  async authenticate(config: AuthConfig): Promise<AuthHeaders> {
    const strategy = this.strategies.get(config.type);

    if (!strategy) {
      throw new AuthenticationError(
        `Unknown authentication type: ${config.type}`,
        { availableTypes: Array.from(this.strategies.keys()) }
      );
    }

    try {
      const headers = await strategy.authenticate(config);
      logger.debug('Authentication successful', { type: config.type });
      return headers;
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }

      if (error instanceof Error) {
        throw new AuthenticationError(
          `Authentication failed: ${error.message}`,
          { type: config.type, originalError: error.name }
        );
      }

      throw new AuthenticationError('Authentication failed', {
        type: config.type,
        error,
      });
    }
  }

  /**
   * Check if authentication type is supported
   */
  isSupported(type: string): boolean {
    return this.strategies.has(type);
  }

  /**
   * Get list of supported authentication types
   */
  getSupportedTypes(): string[] {
    return Array.from(this.strategies.keys());
  }

  /**
   * Clear OAuth2 token cache (if OAuth2 strategy is registered)
   */
  clearOAuth2Cache(): void {
    const oauth2Strategy = this.strategies.get('oauth2') as OAuth2Strategy | undefined;
    if (oauth2Strategy) {
      oauth2Strategy.clearCache();
    }
  }
}

/**
 * Singleton instance
 */
export const authManager = new AuthManager();
