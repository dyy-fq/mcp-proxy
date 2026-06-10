/**
 * Configuration validation schemas using Zod
 */

import { z } from 'zod';

/**
 * HTTP Method schema
 */
export const HttpMethodSchema = z.enum([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

/**
 * Auth type schema
 */
export const AuthTypeSchema = z.enum(['api_key', 'bearer', 'basic', 'oauth2', 'custom']);

/**
 * Rate limit strategy schema
 */
export const RateLimitStrategySchema = z.enum([
  'fixed_window',
  'sliding_window',
  'token_bucket',
]);

/**
 * Circuit breaker configuration schema
 */
export const CircuitBreakerConfigSchema = z.object({
  enabled: z.boolean(),
  timeout: z.number().positive(),
  error_threshold: z.number().min(0).max(100),
  reset_timeout: z.number().positive(),
  volume_threshold: z.number().positive(),
});

/**
 * Rate limit configuration schema
 */
export const RateLimitConfigSchema = z.object({
  enabled: z.boolean(),
  max_requests: z.number().positive(),
  window: z.number().positive(),
  strategy: RateLimitStrategySchema,
});

/**
 * Access control configuration schema
 */
export const AccessControlConfigSchema = z.object({
  enabled: z.boolean(),
  allowed_roles: z.array(z.string()).optional(),
  required_permissions: z.array(z.string()).optional(),
});

/**
 * API Key auth config schema
 */
export const ApiKeyAuthConfigSchema = z.object({
  type: z.literal('api_key'),
  config: z.object({
    key_env: z.string(),
    header_name: z.string().optional(),
    query_param: z.string().optional(),
  }),
});

/**
 * Bearer auth config schema
 */
export const BearerAuthConfigSchema = z.object({
  type: z.literal('bearer'),
  config: z.object({
    token_env: z.string(),
    refresh_token_env: z.string().optional(),
  }),
});

/**
 * Basic auth config schema
 */
export const BasicAuthConfigSchema = z.object({
  type: z.literal('basic'),
  config: z.object({
    username_env: z.string(),
    password_env: z.string(),
  }),
});

/**
 * OAuth2 auth config schema
 */
export const OAuth2AuthConfigSchema = z.object({
  type: z.literal('oauth2'),
  config: z.object({
    client_id: z.string(),
    client_secret_env: z.string(),
    token_url: z.string().url(),
    scope: z.string().optional(),
    grant_type: z.enum(['client_credentials', 'password']).optional(),
  }),
});

/**
 * Custom auth config schema
 */
export const CustomAuthConfigSchema = z.object({
  type: z.literal('custom'),
  config: z.object({
    handler: z.string(),
  }).passthrough(),
});

/**
 * Auth config schema (union)
 */
export const AuthConfigSchema = z.discriminatedUnion('type', [
  ApiKeyAuthConfigSchema,
  BearerAuthConfigSchema,
  BasicAuthConfigSchema,
  OAuth2AuthConfigSchema,
  CustomAuthConfigSchema,
]);

/**
 * Parameter validation schema
 */
export const ParameterValidationSchema = z.object({
  pattern: z.string().optional(),
  min_length: z.number().optional(),
  max_length: z.number().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  format: z.enum(['email', 'url', 'uuid', 'date', 'date-time']).optional(),
  enum: z.array(z.string()).optional(),
});

/**
 * Parameter config schema
 */
export const ParameterConfigSchema = z.object({
  name: z.string(),
  type: z.enum(['string', 'number', 'boolean', 'object', 'array']),
  required: z.boolean(),
  description: z.string(),
  in: z.enum(['path', 'query', 'header', 'body']).optional(),
  validation: ParameterValidationSchema.optional(),
  default: z.unknown().optional(),
});

/**
 * Request body config schema
 */
export const RequestBodyConfigSchema = z.object({
  content_type: z.string(),
  template: z.string().optional(),
  schema: z.unknown().optional(),
});

/**
 * Response config schema
 */
export const ResponseConfigSchema = z.object({
  success_codes: z.array(z.number()).optional(),
  error_codes: z.array(z.number()).optional(),
  transform: z.enum(['json', 'text', 'xml', 'custom']).optional(),
  custom_transformer: z.string().optional(),
});

/**
 * Tool config schema
 */
export const ToolConfigSchema = z.object({
  name: z.string(),
  description: z.string(),
  method: HttpMethodSchema,
  path: z.string(),
  parameters: z.array(ParameterConfigSchema).optional(),
  request_body: RequestBodyConfigSchema.optional(),
  response: ResponseConfigSchema.optional(),
  access_control: AccessControlConfigSchema.optional(),
  rate_limit: RateLimitConfigSchema.optional(),
  timeout: z.number().positive().optional(),
});

/**
 * Service config schema
 */
export const ServiceConfigSchema = z.object({
  name: z.string(),
  description: z.string(),
  base_url: z.string().url(),
  auth: AuthConfigSchema.optional(),
  circuit_breaker: CircuitBreakerConfigSchema.optional(),
  rate_limit: RateLimitConfigSchema.optional(),
  access_control: AccessControlConfigSchema.optional(),
  headers: z.record(z.string()).optional(),
  timeout: z.number().positive().optional(),
  retry: z
    .object({
      enabled: z.boolean(),
      max_attempts: z.number().positive(),
      backoff_ms: z.number().positive(),
    })
    .optional(),
  health_check: z
    .object({
      path: z.string(),
      interval_ms: z.number().positive().optional(),
    })
    .optional(),
  tools: z.array(ToolConfigSchema),
});

/**
 * Global settings schema
 */
export const GlobalSettingsSchema = z.object({
  log_level: z.enum(['debug', 'info', 'warn', 'error']).optional(),
  metrics_enabled: z.boolean().optional(),
  health_check_port: z.number().positive().optional(),
  mcp_server_port: z.number().positive().optional(),
  redis: z
    .object({
      host: z.string(),
      port: z.number().positive(),
      password: z.string().optional(),
      db: z.number().optional(),
    })
    .optional(),
});

/**
 * Root proxy config schema
 */
export const ProxyConfigSchema = z.object({
  version: z.string(),
  settings: GlobalSettingsSchema.optional(),
  services: z.array(ServiceConfigSchema),
});

/**
 * Validate configuration
 */
export function validateConfig(config: unknown) {
  return ProxyConfigSchema.parse(config);
}

/**
 * Validate configuration with detailed errors
 */
export function validateConfigSafe(config: unknown) {
  return ProxyConfigSchema.safeParse(config);
}
