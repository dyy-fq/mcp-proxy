/**
 * Configuration type definitions for MCP Proxy Service
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type AuthType = 'api_key' | 'bearer' | 'basic' | 'oauth2' | 'custom';

export type RateLimitStrategy = 'fixed_window' | 'sliding_window' | 'token_bucket';

/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerConfig {
  enabled: boolean;
  timeout: number; // milliseconds
  error_threshold: number; // percentage (0-100)
  reset_timeout: number; // milliseconds
  volume_threshold: number; // minimum number of requests
}

/**
 * Rate limiting configuration
 */
export interface RateLimitConfig {
  enabled: boolean;
  max_requests: number;
  window: number; // milliseconds
  strategy: RateLimitStrategy;
}

/**
 * Access control configuration
 */
export interface AccessControlConfig {
  enabled: boolean;
  allowed_roles?: string[];
  required_permissions?: string[];
}

/**
 * Authentication configuration base
 */
export interface AuthConfigBase {
  type: AuthType;
}

/**
 * API Key authentication configuration
 */
export interface ApiKeyAuthConfig extends AuthConfigBase {
  type: 'api_key';
  config: {
    key_env: string;
    header_name?: string;
    query_param?: string;
  };
}

/**
 * Bearer token authentication configuration
 */
export interface BearerAuthConfig extends AuthConfigBase {
  type: 'bearer';
  config: {
    token_env: string;
    refresh_token_env?: string;
  };
}

/**
 * Basic authentication configuration
 */
export interface BasicAuthConfig extends AuthConfigBase {
  type: 'basic';
  config: {
    username_env: string;
    password_env: string;
  };
}

/**
 * OAuth2 authentication configuration
 */
export interface OAuth2AuthConfig extends AuthConfigBase {
  type: 'oauth2';
  config: {
    client_id: string;
    client_secret_env: string;
    token_url: string;
    scope?: string;
    grant_type?: 'client_credentials' | 'password';
  };
}

/**
 * Custom authentication configuration
 */
export interface CustomAuthConfig extends AuthConfigBase {
  type: 'custom';
  config: {
    handler: string; // Path to custom auth handler module
    [key: string]: unknown;
  };
}

/**
 * Union type for all authentication configurations
 */
export type AuthConfig =
  | ApiKeyAuthConfig
  | BearerAuthConfig
  | BasicAuthConfig
  | OAuth2AuthConfig
  | CustomAuthConfig;

/**
 * Parameter validation rules
 */
export interface ParameterValidation {
  pattern?: string;
  min_length?: number;
  max_length?: number;
  minimum?: number;
  maximum?: number;
  format?: 'email' | 'url' | 'uuid' | 'date' | 'date-time';
  enum?: string[];
}

/**
 * Tool parameter definition
 */
export interface ParameterConfig {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  required: boolean;
  description: string;
  in?: 'path' | 'query' | 'header' | 'body';
  validation?: ParameterValidation;
  default?: unknown;
}

/**
 * Request body configuration
 */
export interface RequestBodyConfig {
  content_type: string;
  template?: string; // Template string with {{param}} placeholders
  schema?: unknown; // JSON Schema or OpenAPI schema
}

/**
 * Response configuration
 */
export interface ResponseConfig {
  success_codes?: number[];
  error_codes?: number[];
  transform?: 'json' | 'text' | 'xml' | 'custom';
  custom_transformer?: string; // Path to custom transformer module
}

/**
 * Tool definition
 */
export interface ToolConfig {
  name: string;
  description: string;
  method: HttpMethod;
  path: string;
  parameters?: ParameterConfig[];
  request_body?: RequestBodyConfig;
  response?: ResponseConfig;
  access_control?: AccessControlConfig;
  rate_limit?: RateLimitConfig;
  timeout?: number;
}

/**
 * Service definition
 */
export interface ServiceConfig {
  name: string;
  description: string;
  base_url: string;
  auth?: AuthConfig;
  circuit_breaker?: CircuitBreakerConfig;
  rate_limit?: RateLimitConfig;
  access_control?: AccessControlConfig;
  headers?: Record<string, string>;
  timeout?: number;
  retry?: {
    enabled: boolean;
    max_attempts: number;
    backoff_ms: number;
  };
  health_check?: {
    path: string;
    interval_ms?: number;
  };
  tools: ToolConfig[];
}

/**
 * Global settings
 */
export interface GlobalSettings {
  log_level?: 'debug' | 'info' | 'warn' | 'error';
  metrics_enabled?: boolean;
  health_check_port?: number;
  mcp_server_port?: number;
  redis?: {
    host: string;
    port: number;
    password?: string;
    db?: number;
  };
  transport?: import('../transport/types.js').TransportSettings;
}

/**
 * Root configuration
 */
export interface ProxyConfig {
  version: string;
  settings?: GlobalSettings;
  services: ServiceConfig[];
}

/**
 * User context for access control
 */
export interface UserContext {
  id: string;
  roles: string[];
  permissions: string[];
  metadata?: Record<string, unknown>;
}

/**
 * Tool execution context
 */
export interface ToolExecutionContext {
  service: ServiceConfig;
  tool: ToolConfig;
  user?: UserContext;
  request_id: string;
  timestamp: number;
}
