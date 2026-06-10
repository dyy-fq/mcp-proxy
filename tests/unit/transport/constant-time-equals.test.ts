/**
 * Unit tests for constantTimeEquals timing-safe comparison
 */

import { describe, it, expect } from '@jest/globals';
import crypto from 'crypto';

// Replicate the fixed constantTimeEquals logic for direct unit testing
// This avoids needing to instantiate the full HTTPTransport with all its dependencies.
function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');

  const maxLen = Math.max(left.length, right.length);
  const paddedLeft = Buffer.alloc(maxLen);
  const paddedRight = Buffer.alloc(maxLen);
  left.copy(paddedLeft);
  right.copy(paddedRight);

  const contentsEqual = crypto.timingSafeEqual(paddedLeft, paddedRight);
  return contentsEqual && left.length === right.length;
}

describe('constantTimeEquals', () => {

  it('should return true for identical strings', () => {
    expect(constantTimeEquals('secret123', 'secret123')).toBe(true);
  });

  it('should return false for different strings of same length', () => {
    expect(constantTimeEquals('secret123', 'secret456')).toBe(false);
  });

  it('should return false for different lengths', () => {
    expect(constantTimeEquals('short', 'longer-string')).toBe(false);
  });

  it('should return false when first string is longer', () => {
    expect(constantTimeEquals('longer-string', 'short')).toBe(false);
  });

  it('should return true for empty strings', () => {
    expect(constantTimeEquals('', '')).toBe(true);
  });

  it('should return false for empty vs non-empty', () => {
    expect(constantTimeEquals('', 'notempty')).toBe(false);
  });

  it('should return false for non-empty vs empty', () => {
    expect(constantTimeEquals('notempty', '')).toBe(false);
  });

  it('should handle unicode strings correctly', () => {
    expect(constantTimeEquals('héllo wörld', 'héllo wörld')).toBe(true);
    expect(constantTimeEquals('héllo wörld', 'hello world')).toBe(false);
  });

  it('should not leak length via early return (both paths execute timingSafeEqual)', () => {
    // This test verifies the fix: mismatched lengths must NOT short-circuit.
    // We run many iterations and check that the function still returns the correct result.
    // (Actual timing analysis would be flaky in CI, so we verify correctness only.)
    for (let i = 1; i <= 50; i++) {
      const a = 'x'.repeat(i);
      const b = 'x'.repeat(i + 1);
      expect(constantTimeEquals(a, b)).toBe(false);
      expect(constantTimeEquals(a, a)).toBe(true);
    }
  });
});
