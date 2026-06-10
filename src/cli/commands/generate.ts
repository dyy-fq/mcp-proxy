/**
 * Generate command - Generate service configuration from OpenAPI spec
 */

import { writeFileSync } from 'fs';
import { stringify } from 'yaml';
import { openAPIParser } from '../../config/openapi-parser.js';
import { AuthConfig, CircuitBreakerConfig, RateLimitConfig } from '../../types/config.js';

interface GenerateOptions {
  openapi: string;
  serviceName: string;
  baseUrl: string;
  output: string;
  authType?: string;
  authTokenEnv?: string;
  includeOperations?: string;
  excludeOperations?: string;
  includeTags?: string;
  excludeTags?: string;
  circuitBreaker: boolean;
  rateLimit: boolean;
}

export async function generateCommand(options: GenerateOptions) {
  try {
    console.log('🔄 Generating service configuration from OpenAPI spec...\n');

    // Build auth config
    let authConfig: AuthConfig | undefined;
    if (options.authType && options.authTokenEnv) {
      switch (options.authType) {
        case 'bearer':
          authConfig = {
            type: 'bearer',
            config: {
              token_env: options.authTokenEnv,
            },
          };
          break;
        case 'api_key':
          authConfig = {
            type: 'api_key',
            config: {
              key_env: options.authTokenEnv,
            },
          };
          break;
        case 'basic':
          authConfig = {
            type: 'basic',
            config: {
              username_env: `${options.authTokenEnv}_USERNAME`,
              password_env: `${options.authTokenEnv}_PASSWORD`,
            },
          };
          break;
        case 'oauth2':
          authConfig = {
            type: 'oauth2',
            config: {
              client_id: 'client_id',
              client_secret_env: options.authTokenEnv,
              token_url: 'https://auth.example.com/oauth/token',
            },
          };
          break;
      }
    }

    // Build circuit breaker config
    const circuitBreakerConfig: CircuitBreakerConfig | undefined = options.circuitBreaker
      ? {
          enabled: true,
          timeout: 3000,
          error_threshold: 50,
          reset_timeout: 30000,
          volume_threshold: 10,
        }
      : undefined;

    // Build rate limit config
    const rateLimitConfig: RateLimitConfig | undefined = options.rateLimit
      ? {
          enabled: true,
          max_requests: 100,
          window: 60000,
          strategy: 'sliding_window',
        }
      : undefined;

    // Parse filters
    const includeOperations = options.includeOperations?.split(',').map((s) => s.trim());
    const excludeOperations = options.excludeOperations?.split(',').map((s) => s.trim());
    const includeTags = options.includeTags?.split(',').map((s) => s.trim());
    const excludeTags = options.excludeTags?.split(',').map((s) => s.trim());

    // Parse OpenAPI spec
    const serviceConfig = await openAPIParser.parse(options.openapi, {
      serviceName: options.serviceName,
      baseUrl: options.baseUrl,
      auth: authConfig,
      circuitBreaker: circuitBreakerConfig,
      rateLimit: rateLimitConfig,
      includeOperations,
      excludeOperations,
      includeTags,
      excludeTags,
    });

    // Create full config structure
    const fullConfig = {
      version: '1.0',
      services: [serviceConfig],
    };

    // Write to file
    const yamlContent = stringify(fullConfig, {
      indent: 2,
      lineWidth: 100,
    });

    writeFileSync(options.output, yamlContent, 'utf-8');

    console.log('✅ Service configuration generated successfully!\n');
    console.log(`📄 Output file: ${options.output}`);
    console.log(`🔧 Service: ${serviceConfig.name}`);
    console.log(`🛠️  Tools generated: ${serviceConfig.tools.length}`);
    console.log('\nGenerated tools:');
    serviceConfig.tools.forEach((tool, index) => {
      console.log(`  ${index + 1}. ${tool.name} - ${tool.description}`);
    });

    if (authConfig) {
      console.log(`\n⚠️  Don't forget to set the environment variable: ${options.authTokenEnv}`);
    }
  } catch (error) {
    console.error('❌ Failed to generate configuration:', error);
    process.exit(1);
  }
}
