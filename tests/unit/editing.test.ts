import { describe, expect, it } from 'vitest';
import { insertBol } from '../../src/music/tabla/editing';

const atEnd = (value: string, text: string, join = false) => insertBol(value, value.length, value.length, text, join);

describe('inserting a bol from the palette', () => {
  it('adds it as a word, with the caret after it', () => {
    expect(atEnd('Dha', 'Dhin')).toEqual({ value: 'Dha Dhin', caret: 8 });
    expect(insertBol('Dha Na', 3, 3, 'Ge', false)).toEqual({ value: 'Dha Ge Na', caret: 6 });
    // A selection is replaced.
    expect(insertBol('Dha Tin Na', 4, 7, 'Dhin', false).value).toBe('Dha Dhin Na');
  });

  it('joins the matra before it across spaces and tabs, but not across a line break', () => {
    expect(atEnd('Dha', 'Ge', true)).toEqual({ value: 'DhaGe', caret: 5 });
    expect(atEnd('Dha \t ', 'Ge', true)).toEqual({ value: 'DhaGe', caret: 5 });
    expect(atEnd('Dha\n', 'Ge', true).value).toBe('Dha\nGe');
    expect(atEnd('Dha\n  ', 'Ge', true).value).toBe('Dha\nGe');
  });

  it('handles a long run of spaces in one pass', () => {
    const value = ' '.repeat(100_000) + 'Dha' + ' '.repeat(100_000);
    const t = performance.now();
    expect(atEnd(value, '^', true).value.endsWith('Dha^')).toBe(true);
    const spaced = ' '.repeat(100_000) + 'Dha';
    expect(insertBol(spaced, spaced.length, spaced.length, 'Ge', true).value.endsWith('DhaGe')).toBe(true);
    expect(performance.now() - t).toBeLessThan(100);
  });
});
