/**
 * Request validation middleware
 */

import { ParameterConfig, ParameterValidation } from '../types/config.js';
import { ValidationError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Validation result
 */
export interface ValidationResult {
  valid: boolean;
  errors: ValidationErrorDetail[];
  data?: Record<string, unknown>;
}

/**
 * Validation error detail
 */
export interface ValidationErrorDetail {
  field: string;
  message: string;
  value?: unknown;
}

/**
 * Request validator class
 */
export class RequestValidator {
  /**
   * Validate request parameters
   */
  validate(
    params: Record<string, unknown>,
    paramConfigs: ParameterConfig[]
  ): ValidationResult {
    const errors: ValidationErrorDetail[] = [];
    const validatedData: Record<string, unknown> = {};

    for (const config of paramConfigs) {
      const value = params[config.name];

      // Check required
      if (config.required && (value === undefined || value === null)) {
        errors.push({
          field: config.name,
          message: `${config.name} is required`,
        });
        continue;
      }

      // Use default if not provided
      if (value === undefined && config.default !== undefined) {
        validatedData[config.name] = config.default;
        continue;
      }

      // Skip validation if value is not provided and not required
      if (value === undefined) {
        continue;
      }

      // Type validation
      const typeError = this.validateType(config.name, value, config.type);
      if (typeError) {
        errors.push(typeError);
        continue;
      }

      // Custom validation rules
      if (config.validation) {
        const validationErrors = this.validateRules(
          config.name,
          value,
          config.validation
        );
        errors.push(...validationErrors);
      }

      validatedData[config.name] = value;
    }

    if (errors.length > 0) {
      logger.warn('Validation failed', { errors });
      return { valid: false, errors };
    }

    return { valid: true, errors: [], data: validatedData };
  }

  /**
   * Assert validation or throw error
   */
  assertValid(params: Record<string, unknown>, paramConfigs: ParameterConfig[]): void {
    const result = this.validate(params, paramConfigs);

    if (!result.valid) {
      throw new ValidationError('Request validation failed', result.errors);
    }
  }

  /**
   * Validate parameter type
   */
  private validateType(
    name: string,
    value: unknown,
    type: string
  ): ValidationErrorDetail | null {
    switch (type) {
      case 'string':
        if (typeof value !== 'string') {
          return {
            field: name,
            message: `${name} must be a string`,
            value,
          };
        }
        break;

      case 'number':
        if (typeof value !== 'number' || isNaN(value)) {
          return {
            field: name,
            message: `${name} must be a number`,
            value,
          };
        }
        break;

      case 'boolean':
        if (typeof value !== 'boolean') {
          return {
            field: name,
            message: `${name} must be a boolean`,
            value,
          };
        }
        break;

      case 'object':
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return {
            field: name,
            message: `${name} must be an object`,
            value,
          };
        }
        break;

      case 'array':
        if (!Array.isArray(value)) {
          return {
            field: name,
            message: `${name} must be an array`,
            value,
          };
        }
        break;
    }

    return null;
  }

  /**
   * Validate custom rules
   */
  private validateRules(
    name: string,
    value: unknown,
    rules: ParameterValidation
  ): ValidationErrorDetail[] {
    const errors: ValidationErrorDetail[] = [];

    // String validations
    if (typeof value === 'string') {
      if (rules.pattern) {
        const regex = new RegExp(rules.pattern);
        if (!regex.test(value)) {
          errors.push({
            field: name,
            message: `${name} does not match required pattern: ${rules.pattern}`,
            value,
          });
        }
      }

      if (rules.min_length !== undefined && value.length < rules.min_length) {
        errors.push({
          field: name,
          message: `${name} must be at least ${rules.min_length} characters`,
          value,
        });
      }

      if (rules.max_length !== undefined && value.length > rules.max_length) {
        errors.push({
          field: name,
          message: `${name} must be at most ${rules.max_length} characters`,
          value,
        });
      }

      if (rules.format) {
        const formatError = this.validateFormat(name, value, rules.format);
        if (formatError) {
          errors.push(formatError);
        }
      }

      if (rules.enum && !rules.enum.includes(value)) {
        errors.push({
          field: name,
          message: `${name} must be one of: ${rules.enum.join(', ')}`,
          value,
        });
      }
    }

    // Number validations
    if (typeof value === 'number') {
      if (rules.minimum !== undefined && value < rules.minimum) {
        errors.push({
          field: name,
          message: `${name} must be at least ${rules.minimum}`,
          value,
        });
      }

      if (rules.maximum !== undefined && value > rules.maximum) {
        errors.push({
          field: name,
          message: `${name} must be at most ${rules.maximum}`,
          value,
        });
      }
    }

    return errors;
  }

  /**
   * Validate format
   */
  private validateFormat(
    name: string,
    value: string,
    format: string
  ): ValidationErrorDetail | null {
    switch (format) {
      case 'email':
        if (!this.isValidEmail(value)) {
          return {
            field: name,
            message: `${name} must be a valid email address`,
            value,
          };
        }
        break;

      case 'url':
        if (!this.isValidUrl(value)) {
          return {
            field: name,
            message: `${name} must be a valid URL`,
            value,
          };
        }
        break;

      case 'uuid':
        if (!this.isValidUuid(value)) {
          return {
            field: name,
            message: `${name} must be a valid UUID`,
            value,
          };
        }
        break;

      case 'date':
        if (!this.isValidDate(value)) {
          return {
            field: name,
            message: `${name} must be a valid date (YYYY-MM-DD)`,
            value,
          };
        }
        break;

      case 'date-time':
        if (!this.isValidDateTime(value)) {
          return {
            field: name,
            message: `${name} must be a valid ISO 8601 date-time`,
            value,
          };
        }
        break;
    }

    return null;
  }

  /**
   * Email validation
   */
  private isValidEmail(value: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(value);
  }

  /**
   * URL validation
   */
  private isValidUrl(value: string): boolean {
    try {
      new URL(value);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * UUID validation
   */
  private isValidUuid(value: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(value);
  }

  /**
   * Date validation (YYYY-MM-DD)
   */
  private isValidDate(value: string): boolean {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(value)) {
      return false;
    }

    const date = new Date(value);
    return !isNaN(date.getTime());
  }

  /**
   * DateTime validation (ISO 8601)
   */
  private isValidDateTime(value: string): boolean {
    const date = new Date(value);
    return !isNaN(date.getTime());
  }
}

/**
 * Singleton instance
 */
export const requestValidator = new RequestValidator();
