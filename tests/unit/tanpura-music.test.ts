import { describe, expect, it } from 'vitest';
import { DEFAULT_TANPURA, ringSeconds, sanitizeTanpura, toneShelves } from '../../src/music/tanpura/config';
import {
  PRESET_PATTERNS,
  PluckSequencer,
  countSeconds,
  cycleCounts,
  sanitizePattern,
} from '../../src/music/tanpura/pattern';
import { tuneStrings } from '../../src/music/tanpura/strings';

describe('string tuning', () => {
  const sa = 200;
  it('tunes Pa, Ma and Ni to just intervals an octave below', () => {
    expect(tuneStrings(sa, 'pa')[0]!.hz).toBeCloseTo(150, 10); // 3/2 down an octave
    expect(tuneStrings(sa, 'ma')[0]!.hz).toBeCloseTo(133.333, 3); // 4/3 down an octave
    expect(tuneStrings(sa, 'ni')[0]!.hz).toBeCloseTo(187.5, 10); // 15/8 down an octave
    expect(tuneStrings(sa, 'off')[0]!.hz).toBeNull();
  });

  it('tunes the first string equal-tempered when asked', () => {
    expect(tuneStrings(sa, 'pa', 'equal')[0]!.hz).toBeCloseTo(100 * 2 ** (7 / 12), 10);
    expect(tuneStrings(sa, 'ma', 'equal')[0]!.hz).toBeCloseTo(100 * 2 ** (5 / 12), 10);
    expect(tuneStrings(sa, 'pa', 'equal')[1]!.hz).toBe(200);
  });

  it('tunes the jodi to Sa and the last string an octave lower', () => {
    const t = tuneStrings(sa, 'pa');
    expect(t[1]!.hz).toBe(200);
    expect(t[2]!.hz).toBe(200);
    expect(t[3]!.hz).toBe(100);
  });
});

describe('pluck patterns', () => {
  it('gives the Carnatic style a pause after Pa and a six-count cycle', () => {
    expect(cycleCounts(PRESET_PATTERNS.carnatic)).toBe(6);
    expect(PRESET_PATTERNS.carnatic[0]).toEqual({ string: 0, counts: 2 });
    expect(PRESET_PATTERNS.hindustani[0]).toEqual({ string: 0, counts: 1 });
    expect(cycleCounts(PRESET_PATTERNS.hindustani)).toBe(5);
  });

  it('plucks all four strings in order in both styles', () => {
    for (const p of [PRESET_PATTERNS.hindustani, PRESET_PATTERNS.carnatic]) {
      expect(p.map((s) => s.string)).toEqual([0, 1, 2, 3]);
    }
  });

  it('repairs invalid custom patterns', () => {
    expect(sanitizePattern('nope')).toEqual(PRESET_PATTERNS.hindustani);
    expect(sanitizePattern([{ string: null, counts: 1 }])).toEqual(PRESET_PATTERNS.hindustani);
    expect(sanitizePattern([{ string: 7, counts: 1 }, { string: 1, counts: 9 }, 'x'])).toEqual([
      { string: null, counts: 1 },
      { string: 1, counts: 4 },
    ]);
    expect(sanitizePattern(Array.from({ length: 20 }, () => ({ string: 1, counts: 1 })))).toHaveLength(8);
  });
});

describe('PluckSequencer', () => {
  it('produces the Hindustani sequence with even spacing and a longer last string', () => {
    const seq = new PluckSequencer(PRESET_PATTERNS.hindustani, 60, 10);
    const ev = seq.advance(10 + 10);
    expect(ev.slice(0, 5).map((e) => [e.string, e.time])).toEqual([
      [0, 10],
      [1, 11],
      [2, 12],
      [3, 13],
      [0, 15],
    ]);
  });

  it('produces the Carnatic sequence with the pause after Pa', () => {
    const seq = new PluckSequencer(PRESET_PATTERNS.carnatic, 60, 0);
    const ev = seq.advance(12);
    expect(ev.slice(0, 5).map((e) => [e.string, e.time])).toEqual([
      [0, 0],
      [1, 2],
      [2, 3],
      [3, 4],
      [0, 6],
    ]);
  });

  it('returns each pluck exactly once across successive windows', () => {
    const seq = new PluckSequencer(PRESET_PATTERNS.hindustani, 75, 0);
    const all = [...seq.advance(0.5), ...seq.advance(1.7), ...seq.advance(1.7), ...seq.advance(30)];
    const times = all.map((e) => e.time);
    expect(new Set(times).size).toBe(times.length);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('changes speed from the next step without restarting', () => {
    const seq = new PluckSequencer(PRESET_PATTERNS.hindustani, 60, 0);
    seq.advance(1.5); // plucks at 0 and 1
    seq.setSpeed(120);
    const next = seq.advance(3);
    expect(next.map((e) => [e.string, e.time])).toEqual([
      [2, 2],
      [3, 2.5],
    ]);
  });

  it('skips rests without sounding', () => {
    const seq = new PluckSequencer(
      [
        { string: 1, counts: 1 },
        { string: null, counts: 2 },
      ],
      60,
      0,
    );
    expect(seq.advance(6).map((e) => e.time)).toEqual([0, 3]);
  });

  it('restarts the cycle at the current time after an interruption', () => {
    const seq = new PluckSequencer(PRESET_PATTERNS.hindustani, 60, 0);
    seq.advance(2.5);
    seq.reset(100);
    expect(seq.advance(100.1)).toEqual([{ time: 100, string: 0, step: 0 }]);
  });
});

describe('tanpura config', () => {
  it('sanitizes anything into a valid config', () => {
    expect(sanitizeTanpura(null)).toEqual(DEFAULT_TANPURA);
    const c = sanitizeTanpura({ firstString: 'ga', speed: 9999, levels: [200, -1], tone: -500, style: 'carnatic' });
    expect(c.firstString).toBe('pa');
    expect(c.speed).toBe(150);
    expect(c.levels).toEqual([100, 0, 75, 85]);
    expect(c.tone).toBe(-100);
    expect(c.style).toBe('carnatic');
  });

  it('maps sustain, tone and speed to sound parameters', () => {
    expect(ringSeconds(0)).toBe(1.5);
    expect(ringSeconds(100)).toBe(7);
    expect(toneShelves(0)).toEqual({ lowDb: -0, highDb: 0 });
    expect(toneShelves(100)).toEqual({ lowDb: -6, highDb: 8 });
    expect(toneShelves(-100)).toEqual({ lowDb: 6, highDb: -8 });
    expect(countSeconds(60)).toBe(1);
    expect(countSeconds(1)).toBe(3); // clamped to 20/min
  });
});
