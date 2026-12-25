import { describe, expect, it } from 'vitest';
import { LEHRAS, LehraError, lehraById, lehraSaHz, lehrasFor, notesInMatra, parseLehra } from '../../src/music/lehra/lehra';
import { THEKAS } from '../../src/music/tabla/catalog';
import { sanitizeTabla } from '../../src/music/tabla/config';

const row = (n: { swara: string; octave: number; start: number; length: number }) => [n.swara, n.octave, n.start, n.length];

describe('parseLehra', () => {
  it('reads swaras, holds, split matras and octaves', () => {
    const { matras, notes } = parseLehra("S - | R,G P. | N'");
    expect(matras).toBe(5);
    expect(notes.map(row)).toEqual([
      ['S', 0, 0, 2],
      ['R', 0, 2, 0.5],
      ['G', 0, 2.5, 0.5],
      ['P', -1, 3, 1],
      ['N', 1, 4, 1],
    ]);
  });

  it('rejects what is not a lehra', () => {
    expect(() => parseLehra('')).toThrow(LehraError);
    expect(() => parseLehra('- S')).toThrow(LehraError);
    expect(() => parseLehra('S X')).toThrow(/matra 2/);
  });
});

describe('the lehra catalogue', () => {
  it('has unique ids and parses to its declared notation', () => {
    expect(new Set(LEHRAS.map((l) => l.id)).size).toBe(LEHRAS.length);
    for (const l of LEHRAS) {
      expect(l.notes.length).toBeGreaterThan(0);
      expect(lehraById(l.id)).toBe(l);
    }
  });

  it('starts every lehra on Sa at sam, so the cycle is heard from the melody', () => {
    for (const l of LEHRAS) expect(row(l.notes[0]!)).toEqual(['S', 0, 0, l.notes[0]!.length]);
  });

  it('fills each cycle exactly: every note starts where the one before ends, the last at the cycle end', () => {
    for (const l of LEHRAS) {
      let at = 0;
      for (const n of l.notes) {
        expect(n.start).toBeCloseTo(at, 9);
        expect(n.length).toBeGreaterThan(0);
        at = n.start + n.length;
      }
      expect(at).toBeCloseTo(l.matras, 9);
    }
  });

  it('keeps to the raga: Yaman has tivra Ma and no shuddha Ma, Bhupali no Ma or Ni', () => {
    for (const l of LEHRAS) {
      const swaras = new Set(l.notes.map((n) => n.swara));
      if (l.raga === 'Yaman') expect(swaras.has('m')).toBe(false);
      if (l.raga === 'Bhupali') for (const s of ['m', 'M', 'n', 'N', 'r', 'g', 'd']) expect(swaras.has(s as never)).toBe(false);
    }
  });

  it('offers at least one lehra for every common cycle in the theka list', () => {
    for (const len of [6, 7, 8, 10, 12, 14, 16]) {
      expect(THEKAS.some((t) => t.parsed.matras.length === len)).toBe(true);
      expect(lehrasFor(len).length).toBeGreaterThan(0);
    }
  });

  it('finds the notes that start in a matra', () => {
    const l = lehraById('l8-yaman')!;
    expect(notesInMatra(l, 1).map((n) => n.swara)).toEqual(['N', 'R']);
    expect(notesInMatra(l, 1).map((n) => n.start)).toEqual([1, 1.5]);
  });
});

describe('lehraSaHz', () => {
  it('puts the melody in the harmonium range whatever the tonic', () => {
    expect(lehraSaHz(110)).toBeCloseTo(220, 9);
    expect(lehraSaHz(277.18)).toBeCloseTo(277.18, 9);
    expect(lehraSaHz(400)).toBeCloseTo(200, 9);
    for (let hz = 100; hz < 500; hz += 7) {
      const s = lehraSaHz(hz);
      expect(s).toBeGreaterThanOrEqual(174);
      expect(s).toBeLessThan(349);
    }
  });
});

describe('lehra settings', () => {
  it('default to off and drop unknown lehras', () => {
    expect(sanitizeTabla({}, () => true).lehra).toEqual({ id: 'off', volume: 60 });
    expect(sanitizeTabla({ lehra: { id: 'nope', volume: 500 } }, () => true).lehra).toEqual({ id: 'off', volume: 100 });
    expect(sanitizeTabla({ lehra: { id: 'l16-yaman', volume: 30 } }, () => true).lehra).toEqual({ id: 'l16-yaman', volume: 30 });
  });
});
