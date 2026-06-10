/**
 * Bearer token authentication strategy
 */

import { AuthStrategy, AuthHeaders } from '../types.js';
import { BearerAuthConfig } from '../../types/config.js';
import { AuthenticationError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export class BearerStrategy implements AuthStrategy {
  readonly type = 'bearer';

  async authenticate(config: BearerAuthConfig): Promise<AuthHeaders> {
    const token = process.env[config.config.token_env];

    if (!token) {
      throw new AuthenticationError(
        `Bearer token not found in environment variable: ${config.config.token_env}`
      );
    }

    logger.debug('Bearer token authentication', {
      envVar: config.config.token_env,
    });

    return {
      Authorization: `Bearer ${token}`,
    };
  }
}
