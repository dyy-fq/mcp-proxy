/**
 * OAuth2 authentication strategy
 */

import axios from 'axios';
import { AuthStrategy, AuthHeaders, TokenCacheEntry } from '../types.js';
import { OAuth2AuthConfig } from '../../types/config.js';
import { AuthenticationError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export class OAuth2Strategy implements AuthStrategy {
  readonly type = 'oauth2';
  private tokenCache: Map<string, TokenCacheEntry> = new Map();

  async authenticate(config: OAuth2AuthConfig): Promise<AuthHeaders> {
    const clientSecret = process.env[config.config.client_secret_env];

    if (!clientSecret) {
      throw new AuthenticationError(
        `OAuth2 client secret not found in environment variable: ${config.config.client_secret_env}`
      );
    }

    // Check cache
    const cacheKey = `${config.config.client_id}:${config.config.token_url}`;
    const cached = this.tokenCache.get(cacheKey);

    if (cached && cached.expires > Date.now()) {
      logger.debug('Using cached OAuth2 token', { clientId: config.config.client_id });
      return {
        Authorization: `Bearer ${cached.token}`,
      };
    }

    // Fetch new token
    logger.debug('Fetching new OAuth2 token', {
      clientId: config.config.client_id,
      tokenUrl: config.config.token_url,
    });

    try {
      const token = await this.fetchToken(config, clientSecret);
      
      // Cache token
      this.tokenCache.set(cacheKey, token);

      return {
        Authorization: `Bearer ${token.token}`,
      };
    } catch (error) {
      if (axios.isAxiosError(error)) {
        throw new AuthenticationError(
          `OAuth2 token fetch failed: ${error.message}`,
          {
            status: error.response?.status,
            data: error.response?.data,
          }
        );
      }
      throw error;
    }
  }

  private async fetchToken(
    config: OAuth2AuthConfig,
    clientSecret: string
  ): Promise<TokenCacheEntry> {
    const grantType = config.config.grant_type || 'client_credentials';

    const params = new URLSearchParams({
      grant_type: grantType,
      client_id: config.config.client_id,
      client_secret: clientSecret,
    });

    if (config.config.scope) {
      params.append('scope', config.config.scope);
    }

    const response = await axios.post<{
      access_token: string;
      expires_in?: number;
      token_type?: string;
    }>(config.config.token_url, params, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });

    const expiresIn = response.data.expires_in || 3600; // Default 1 hour
    const expires = Date.now() + expiresIn * 1000 - 60000; // Subtract 1 minute for safety

    logger.info('OAuth2 token fetched successfully', {
      clientId: config.config.client_id,
      expiresIn,
    });

    return {
      token: response.data.access_token,
      expires,
    };
  }

  /**
   * Clear token cache
   */
  clearCache(): void {
    this.tokenCache.clear();
    logger.debug('OAuth2 token cache cleared');
  }

  /**
   * Clear specific token from cache
   */
  clearTokenCache(clientId: string, tokenUrl: string): void {
    const cacheKey = `${clientId}:${tokenUrl}`;
    this.tokenCache.delete(cacheKey);
    logger.debug('OAuth2 token cache cleared for client', { clientId });
  }
}
