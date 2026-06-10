/**
 * Authentication types and interfaces
 */

import { AuthConfig } from '../types/config.js';

/**
 * Authentication headers
 */
export type AuthHeaders = Record<string, string>;

/**
 * Authentication strategy interface
 */
export interface AuthStrategy {
  readonly type: string;
  authenticate(config: AuthConfig): Promise<AuthHeaders>;
}

/**
 * Token cache entry
 */
export interface TokenCacheEntry {
  token: string;
  expires: number;
}
