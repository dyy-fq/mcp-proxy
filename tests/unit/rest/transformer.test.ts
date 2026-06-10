import { describe, it, expect, jest } from '@jest/globals';
import { ResponseTransformer, responseTransformer } from '../../../src/rest/transformer.js';

jest.mock('../../../src/utils/logger.js', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('ResponseTransformer', () => {
  const transformer = new ResponseTransformer();

  describe('transform', () => {
    describe('json (default)', () => {
      it('should return object data as-is', () => {
        const response = { status: 200, data: { id: 1, name: 'test' }, headers: {} };
        const result = transformer.transform(response);
        expect(result).toEqual({ id: 1, name: 'test' });
      });

      it('should parse string data as JSON', () => {
        const response = { status: 200, data: '{"key":"value"}', headers: {} };
        const result = transformer.transform(response);
        expect(result).toEqual({ key: 'value' });
      });

      it('should wrap unparseable string in value object', () => {
        const response = { status: 200, data: 'plain text', headers: {} };
        const result = transformer.transform(response);
        expect(result).toEqual({ value: 'plain text' });
      });

      it('should return non-object/non-string data directly', () => {
        const response = { status: 200, data: 42, headers: {} };
        const result = transformer.transform(response);
        expect(result).toBe(42);
      });

      it('should handle null data', () => {
        const response = { status: 200, data: null, headers: {} };
        const result = transformer.transform(response);
        expect(result).toBeNull();
      });
    });

    describe('text', () => {
      it('should wrap string data in text object', () => {
        const response = { status: 200, data: 'hello world', headers: {} };
        const result = transformer.transform(response, { transform: 'text' });
        expect(result).toEqual({ text: 'hello world' });
      });

      it('should stringify non-string data', () => {
        const response = { status: 200, data: { a: 1 }, headers: {} };
        const result = transformer.transform(response, { transform: 'text' });
        expect(result).toEqual({ text: JSON.stringify({ a: 1 }) });
      });
    });

    describe('xml', () => {
      it('should wrap string data in xml object', () => {
        const response = { status: 200, data: '<root><item/></root>', headers: {} };
        const result = transformer.transform(response, { transform: 'xml' });
        expect(result).toEqual({ xml: '<root><item/></root>' });
      });

      it('should stringify non-string data', () => {
        const response = { status: 200, data: { a: 1 }, headers: {} };
        const result = transformer.transform(response, { transform: 'xml' });
        expect(result).toEqual({ xml: JSON.stringify({ a: 1 }) });
      });
    });

    describe('custom', () => {
      it('should fall back to json transformation', () => {
        const response = { status: 200, data: { id: 1 }, headers: {} };
        const result = transformer.transform(response, { transform: 'custom' });
        expect(result).toEqual({ id: 1 });
      });
    });

    describe('success_codes', () => {
      it('should not warn for status in success_codes', () => {
        const response = { status: 201, data: {}, headers: {} };
        // No warning expected for success
        const result = transformer.transform(response, { success_codes: [200, 201] });
        expect(result).toEqual({});
      });

      it('should treat non-success status as non-error by default (2xx)', () => {
        const response = { status: 200, data: { ok: true }, headers: {} };
        const result = transformer.transform(response);
        expect(result).toEqual({ ok: true });
      });
    });

    describe('no config', () => {
      it('should default to json transform when config is undefined', () => {
        const response = { status: 200, data: { test: 1 }, headers: {} };
        const result = transformer.transform(response, undefined);
        expect(result).toEqual({ test: 1 });
      });
    });
  });

  describe('formatError', () => {
    it('should format error with message and type', () => {
      const err = new TypeError('bad input');
      const result = transformer.formatError(err);
      expect(result).toEqual({
        error: {
          message: 'bad input',
          type: 'TypeError',
          status: 500,
        },
      });
    });

    it('should use provided status', () => {
      const err = new Error('not found');
      const result = transformer.formatError(err, 404);
      expect(result).toEqual({
        error: {
          message: 'not found',
          type: 'Error',
          status: 404,
        },
      });
    });
  });

  describe('extractFields', () => {
    it('should extract specified fields from object', () => {
      const data = { id: 1, name: 'test', email: 'a@b.com', secret: 'x' };
      const result = transformer.extractFields(data, ['id', 'name', 'email']);
      expect(result).toEqual({ id: 1, name: 'test', email: 'a@b.com' });
    });

    it('should skip fields not present in data', () => {
      const data = { id: 1 };
      const result = transformer.extractFields(data, ['id', 'name']);
      expect(result).toEqual({ id: 1 });
    });

    it('should return empty object for non-object input', () => {
      expect(transformer.extractFields(null, ['a'])).toEqual({});
      expect(transformer.extractFields('string', ['a'])).toEqual({});
      expect(transformer.extractFields(42, ['a'])).toEqual({});
    });
  });

  describe('paginateResponse', () => {
    const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    it('should paginate first page correctly', () => {
      const result = transformer.paginateResponse(data, 1, 3);
      expect(result.data).toEqual([1, 2, 3]);
      expect(result.pagination).toEqual({
        page: 1,
        limit: 3,
        total: 10,
        hasMore: true,
      });
    });

    it('should paginate last page correctly', () => {
      const result = transformer.paginateResponse(data, 4, 3);
      expect(result.data).toEqual([10]);
      expect(result.pagination).toEqual({
        page: 4,
        limit: 3,
        total: 10,
        hasMore: false,
      });
    });

    it('should return empty data for page beyond range', () => {
      const result = transformer.paginateResponse(data, 100, 3);
      expect(result.data).toEqual([]);
      expect(result.pagination.hasMore).toBe(false);
    });

    it('should return empty array for non-array input', () => {
      const result = transformer.paginateResponse({ not: 'array' }, 1, 10);
      expect(result.data).toEqual([]);
      expect(result.pagination.total).toBe(0);
    });

    it('should handle exact page boundary', () => {
      const result = transformer.paginateResponse(data, 2, 5);
      expect(result.data).toEqual([6, 7, 8, 9, 10]);
      expect(result.pagination.hasMore).toBe(false);
    });
  });
});

describe('responseTransformer singleton', () => {
  it('should be an instance of ResponseTransformer', () => {
    expect(responseTransformer).toBeInstanceOf(ResponseTransformer);
  });
});
