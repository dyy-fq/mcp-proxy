#!/usr/bin/env node
/**
 * MCP Proxy CLI - Command line interface for managing the proxy
 */

import { Command } from 'commander';
import { generateCommand } from './commands/generate.js';
import { validateCommand } from './commands/validate.js';
import { serveCommand } from './commands/serve.js';

const program = new Command();

program
  .name('mcp-proxy')
  .description('MCP Proxy Service - CLI for managing REST API to MCP tool conversion')
  .version('1.0.0');

// Generate command
program
  .command('generate')
  .description('Generate service configuration from OpenAPI/Swagger specification')
  .requiredOption('-i, --openapi <path>', 'Path to OpenAPI/Swagger specification file')
  .requiredOption('-n, --service-name <name>', 'Service name')
  .requiredOption('-u, --base-url <url>', 'Base URL for the service')
  .option('-o, --output <path>', 'Output file path', './config/generated-service.yaml')
  .option('--auth-type <type>', 'Authentication type (api_key, bearer, basic, oauth2)')
  .option('--auth-token-env <var>', 'Environment variable for auth token')
  .option('--include-operations <ops>', 'Comma-separated list of operation IDs to include')
  .option('--exclude-operations <ops>', 'Comma-separated list of operation IDs to exclude')
  .option('--include-tags <tags>', 'Comma-separated list of tags to include')
  .option('--exclude-tags <tags>', 'Comma-separated list of tags to exclude')
  .option('--circuit-breaker', 'Enable circuit breaker (default: true)', true)
  .option('--rate-limit', 'Enable rate limiting (default: true)', true)
  .action(generateCommand);

// Validate command
program
  .command('validate')
  .description('Validate service configuration file')
  .requiredOption('-c, --config <path>', 'Path to configuration file')
  .option('--strict', 'Enable strict validation', false)
  .action(validateCommand);

// Serve command
program
  .command('serve')
  .description('Start the MCP Proxy server')
  .option('-c, --config <path>', 'Path to configuration file', './config/services.yaml')
  .option('-p, --port <number>', 'Server port', '3000')
  .action(serveCommand);

// Parse command line arguments
program.parse();
