/**
 * Validate command - Validate service configuration file
 */

import { loadConfig } from '../../config/loader.js';

interface ValidateOptions {
  config: string;
  strict: boolean;
}

export async function validateCommand(options: ValidateOptions) {
  try {
    console.log('🔍 Validating configuration file...\n');
    console.log(`📄 File: ${options.config}\n`);

    // Load and validate config
    const config = await loadConfig(options.config);

    console.log('✅ Configuration is valid!\n');
    console.log('📊 Summary:');
    console.log(`  Version: ${config.version}`);
    console.log(`  Services: ${config.services.length}`);
    console.log(`  Total tools: ${config.services.reduce((sum, s) => sum + s.tools.length, 0)}\n`);

    console.log('🔧 Services:');
    for (const service of config.services) {
      console.log(`\n  ${service.name}`);
      console.log(`    Description: ${service.description}`);
      console.log(`    Base URL: ${service.base_url}`);
      console.log(`    Auth: ${service.auth?.type || 'none'}`);
      console.log(`    Circuit Breaker: ${service.circuit_breaker?.enabled ? 'enabled' : 'disabled'}`);
      console.log(`    Rate Limit: ${service.rate_limit?.enabled ? 'enabled' : 'disabled'}`);
      console.log(`    Tools: ${service.tools.length}`);

      if (options.strict) {
        // Additional strict validation
        for (const tool of service.tools) {
          if (!tool.description || tool.description.length < 10) {
            console.warn(`    ⚠️  Tool "${tool.name}" has a short description`);
          }

          if (tool.parameters) {
            for (const param of tool.parameters) {
              if (param.required && !param.description) {
                console.warn(
                  `    ⚠️  Required parameter "${param.name}" in tool "${tool.name}" has no description`
                );
              }
            }
          }
        }
      }
    }

    console.log('\n✨ Configuration validation complete!');
  } catch (error) {
    console.error('\n❌ Configuration validation failed:');
    if (error instanceof Error) {
      console.error(`   ${error.message}`);
      if ('details' in error) {
        console.error('\n   Details:', JSON.stringify((error as any).details, null, 2));
      }
    } else {
      console.error('   Unknown error:', error);
    }
    process.exit(1);
  }
}
