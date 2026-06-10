/**
 * Configuration loader - supports YAML and JSON files
 */

import { readFileSync } from 'fs';
import { parse as parseYaml } from 'yaml';
import { ProxyConfig } from '../types/config.js';
import { validateConfigSafe } from './schema.js';
import { ConfigurationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Load configuration from file
 */
export async function loadConfig(filePath: string): Promise<ProxyConfig> {
  try {
    logger.info('Loading configuration', { filePath });

    // Read file
    const fileContent = readFileSync(filePath, 'utf-8');

    // Parse based on file extension
    let rawConfig: unknown;
    if (filePath.endsWith('.yaml') || filePath.endsWith('.yml')) {
      rawConfig = parseYaml(fileContent);
    } else if (filePath.endsWith('.json')) {
      rawConfig = JSON.parse(fileContent);
    } else {
      throw new ConfigurationError(
        `Unsupported file format: ${filePath}. Only .yaml, .yml, and .json are supported.`
      );
    }

    // Validate configuration
    const result = validateConfigSafe(rawConfig);
    if (!result.success) {
      const errors = result.error.errors.map((err) => ({
        path: err.path.join('.'),
        message: err.message,
      }));

      logger.error('Configuration validation failed', { errors });
      throw new ConfigurationError('Invalid configuration', errors);
    }

    const config = result.data;

    // Validate environment variables for auth configs
    validateAuthEnvironmentVariables(config);

    logger.info('Configuration loaded successfully', {
      services: config.services.length,
      version: config.version,
    });

    return config;
  } catch (error) {
    if (error instanceof ConfigurationError) {
      throw error;
    }

    if (error instanceof Error) {
      throw new ConfigurationError(`Failed to load configuration: ${error.message}`, {
        originalError: error.name,
      });
    }

    throw new ConfigurationError('Failed to load configuration', { error });
  }
}

/**
 * Validate that required environment variables exist
 */
function validateAuthEnvironmentVariables(config: ProxyConfig): void {
  const missingVars: string[] = [];

  for (const service of config.services) {
    if (!service.auth) continue;

    switch (service.auth.type) {
      case 'api_key':
        if (!process.env[service.auth.config.key_env]) {
          missingVars.push(service.auth.config.key_env);
        }
        break;

      case 'bearer':
        if (!process.env[service.auth.config.token_env]) {
          missingVars.push(service.auth.config.token_env);
        }
        break;

      case 'basic':
        if (!process.env[service.auth.config.username_env]) {
          missingVars.push(service.auth.config.username_env);
        }
        if (!process.env[service.auth.config.password_env]) {
          missingVars.push(service.auth.config.password_env);
        }
        break;

      case 'oauth2':
        if (!process.env[service.auth.config.client_secret_env]) {
          missingVars.push(service.auth.config.client_secret_env);
        }
        break;
    }
  }

  if (missingVars.length > 0) {
    throw new ConfigurationError(
      'Missing required environment variables for authentication',
      { missingVars }
    );
  }
}

/**
 * Load multiple configuration files and merge them
 */
export async function loadConfigs(filePaths: string[]): Promise<ProxyConfig> {
  if (filePaths.length === 0) {
    throw new ConfigurationError('No configuration files provided');
  }

  if (filePaths.length === 1) {
    return loadConfig(filePaths[0]);
  }

  // Load all configs
  const configs = await Promise.all(filePaths.map((path) => loadConfig(path)));

  // Merge configs
  const mergedConfig: ProxyConfig = {
    version: configs[0].version,
    settings: configs[0].settings,
    services: [],
  };

  // Merge services from all configs
  for (const config of configs) {
    mergedConfig.services.push(...config.services);
  }

  // Check for duplicate service names
  const serviceNames = new Set<string>();
  for (const service of mergedConfig.services) {
    if (serviceNames.has(service.name)) {
      throw new ConfigurationError(`Duplicate service name: ${service.name}`);
    }
    serviceNames.add(service.name);
  }

  logger.info('Merged configurations', {
    files: filePaths.length,
    services: mergedConfig.services.length,
  });

  return mergedConfig;
}

/**
 * Get default configuration values
 */
export function getDefaultConfig(): Partial<ProxyConfig> {
  return {
    version: '1.0',
    settings: {
      log_level: 'info',
      metrics_enabled: true,
      health_check_port: 8080,
      mcp_server_port: 3000,
    },
  };
}

/**
 * Merge configuration with defaults
 */
export function mergeWithDefaults(config: ProxyConfig): ProxyConfig {
  const defaults = getDefaultConfig();

  return {
    ...config,
    settings: {
      ...defaults.settings,
      ...config.settings,
    },
  };
}
