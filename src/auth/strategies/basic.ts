/**
 * Basic authentication strategy
 */

import { AuthStrategy, AuthHeaders } from '../types.js';
import { BasicAuthConfig } from '../../types/config.js';
import { AuthenticationError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';

export class BasicStrategy implements AuthStrategy {
  readonly type = 'basic';

  async authenticate(config: BasicAuthConfig): Promise<AuthHeaders> {
    const username = process.env[config.config.username_env];
    const password = process.env[config.config.password_env];

    if (!username) {
      throw new AuthenticationError(
        `Username not found in environment variable: ${config.config.username_env}`
      );
    }

    if (!password) {
      throw new AuthenticationError(
        `Password not found in environment variable: ${config.config.password_env}`
      );
    }

    logger.debug('Basic authentication', {
      usernameEnv: config.config.username_env,
    });

    // Encode credentials in base64
    const credentials = Buffer.from(`${username}:${password}`).toString('base64');

    return {
      Authorization: `Basic ${credentials}`,
    };
  }
}
