/**
 * Response transformation layer - converts REST responses to MCP format
 */

import { RestResponse } from './client.js';
import { ResponseConfig } from '../types/config.js';
import { logger } from '../utils/logger.js';

/**
 * Transform REST response to MCP tool result
 */
export class ResponseTransformer {
  /**
   * Transform response based on configuration
   */
  transform(response: RestResponse, config?: ResponseConfig): unknown {
    // Check if response is successful
    const isSuccess = this.isSuccessResponse(response.status, config);

    if (!isSuccess) {
      logger.warn('Response indicates error', {
        status: response.status,
        successCodes: config?.success_codes,
      });
    }

    // Apply transformation based on type
    const transformType = config?.transform || 'json';

    switch (transformType) {
      case 'json':
        return this.transformJson(response);

      case 'text':
        return this.transformText(response);

      case 'xml':
        return this.transformXml(response);

      case 'custom':
        // Custom transformer would be loaded from config.custom_transformer
        return this.transformJson(response);

      default:
        return this.transformJson(response);
    }
  }

  /**
   * Check if response status is successful
   */
  private isSuccessResponse(status: number, config?: ResponseConfig): boolean {
    if (config?.success_codes) {
      return config.success_codes.includes(status);
    }

    // Default: 2xx status codes are successful
    return status >= 200 && status < 300;
  }

  /**
   * Transform JSON response
   */
  private transformJson(response: RestResponse): unknown {
    // If data is already an object, return as is
    if (typeof response.data === 'object') {
      return response.data;
    }

    // If data is a string, try to parse as JSON
    if (typeof response.data === 'string') {
      try {
        return JSON.parse(response.data);
      } catch {
        return { value: response.data };
      }
    }

    return response.data;
  }

  /**
   * Transform text response
   */
  private transformText(response: RestResponse): unknown {
    if (typeof response.data === 'string') {
      return { text: response.data };
    }

    return { text: JSON.stringify(response.data) };
  }

  /**
   * Transform XML response
   */
  private transformXml(response: RestResponse): unknown {
    // For now, return as text
    // In a real implementation, you might want to parse XML to JSON
    if (typeof response.data === 'string') {
      return { xml: response.data };
    }

    return { xml: JSON.stringify(response.data) };
  }

  /**
   * Format error response
   */
  formatError(error: Error, status?: number): unknown {
    return {
      error: {
        message: error.message,
        type: error.name,
        status: status || 500,
      },
    };
  }

  /**
   * Extract specific fields from response
   */
  extractFields(data: unknown, fields: string[]): Record<string, unknown> {
    if (typeof data !== 'object' || data === null) {
      return {};
    }

    const result: Record<string, unknown> = {};
    const dataObj = data as Record<string, unknown>;

    for (const field of fields) {
      if (field in dataObj) {
        result[field] = dataObj[field];
      }
    }

    return result;
  }

  /**
   * Paginate response data
   */
  paginateResponse(
    data: unknown,
    page: number,
    limit: number
  ): {
    data: unknown[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      hasMore: boolean;
    };
  } {
    if (!Array.isArray(data)) {
      return {
        data: [],
        pagination: {
          page,
          limit,
          total: 0,
          hasMore: false,
        },
      };
    }

    const start = (page - 1) * limit;
    const end = start + limit;
    const paginatedData = data.slice(start, end);

    return {
      data: paginatedData,
      pagination: {
        page,
        limit,
        total: data.length,
        hasMore: end < data.length,
      },
    };
  }
}

/**
 * Singleton instance
 */
export const responseTransformer = new ResponseTransformer();
