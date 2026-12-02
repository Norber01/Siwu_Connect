import { describe, expect, it } from 'vitest';
import { splitMessage } from './util';

describe('splitMessage', () => {
  it('keeps short text whole', () => expect(splitMessage('hello', 2000)).toEqual(['hello']));
  it('splits at paragraphs, keeps every word, and stays under the limit', () => {
    const text = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} ` + 'word '.repeat(20)).join('\n\n');
    const parts = splitMessage(text, 500);
    expect(parts.length).toBeGreaterThan(1);
    parts.forEach((p) => expect(p.length).toBeLessThanOrEqual(500));
    expect(parts.join(' ').split(/\s+/).filter(Boolean)).toEqual(text.split(/\s+/).filter(Boolean));
  });
  it('cuts text with no spaces', () => expect(splitMessage('x'.repeat(4500), 2000).map((p) => p.length)).toEqual([2000, 2000, 500]));
});
