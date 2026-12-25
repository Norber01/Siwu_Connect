import { describe, expect, it } from 'vitest';
import { isChristmasSeason } from './Christmas';

describe('Christmas decorations', () => {
  it('show from 15 December to 1 January only', () => {
    expect(isChristmasSeason(new Date(2026, 11, 14, 23, 59))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 11, 15, 0, 0))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 25, 12))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 1, 23, 59))).toBe(true);
    expect(isChristmasSeason(new Date(2027, 0, 2, 0, 0))).toBe(false);
    expect(isChristmasSeason(new Date(2027, 6, 1))).toBe(false);
  });
});
