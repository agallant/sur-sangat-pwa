import { describe, expect, it } from 'vitest';
import { dbToGain, smoothSet, volumeToGain } from '../../src/audio/gain';
import { FakeAudioParam } from '../fakes/fakeAudioContext';

describe('volumeToGain', () => {
  it('maps 0 to silence and 100 to unity', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(100)).toBeCloseTo(1, 10);
  });

  it('is monotonic with an audio taper', () => {
    let prev = 0;
    for (let v = 1; v <= 100; v++) {
      const g = volumeToGain(v);
      expect(g).toBeGreaterThan(prev);
      prev = g;
    }
    expect(volumeToGain(10)).toBeCloseTo(dbToGain(-40), 6);
    expect(20 * Math.log10(volumeToGain(80))).toBeCloseTo(-3.88, 2);
  });

  it('clamps out-of-range and invalid input', () => {
    expect(volumeToGain(-5)).toBe(0);
    expect(volumeToGain(Number.NaN)).toBe(0);
    expect(volumeToGain(250)).toBeCloseTo(1, 10);
  });
});

describe('smoothSet', () => {
  it('pins the current value and glides to the target instead of jumping', () => {
    const p = new FakeAudioParam(0.5);
    smoothSet(p as unknown as AudioParam, 0.2, 3);
    expect(p.events.map((e) => e.type)).toEqual(['cancel', 'set', 'target']);
    expect(p.events[1]).toMatchObject({ value: 0.5, time: 3 });
    expect(p.events[2]).toMatchObject({ value: 0.2, time: 3 });
  });
});
