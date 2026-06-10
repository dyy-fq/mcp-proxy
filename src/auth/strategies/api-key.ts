/**
 * API Key authentication strategy
 */

import { AuthStrategy, AuthHeaders } from '../types.js';
import { ApiKeyAuthConfig } from '../../types/config.js';
import { AuthenticationError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export class ApiKeyStrategy implements AuthStrategy {
  readonly type = 'api_key';

  async authenticate(config: ApiKeyAuthConfig): Promise<AuthHeaders> {
    const apiKey = process.env[config.config.key_env];

    if (!apiKey) {
      throw new AuthenticationError(
        `API key not found in environment variable: ${config.config.key_env}`
      );
    }

    logger.debug('API key authentication', {
      envVar: config.config.key_env,
      headerName: config.config.header_name,
    });

    // Use custom header name if provided, otherwise default to X-API-Key
    if (config.config.header_name) {
      return { [config.config.header_name]: apiKey };
    }

    // Use query parameter if specified
    if (config.config.query_param) {
      // Note: Query params will be handled by the REST client
      return { 'X-API-Key-Query': apiKey };
    }

    return { 'X-API-Key': apiKey };
  }
}
