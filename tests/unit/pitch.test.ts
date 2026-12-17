import { describe, expect, it } from 'vitest';
import {
  TONIC_MAX_MIDI,
  TONIC_MIN_MIDI,
  centsToRatio,
  clampTonic,
  describePitch,
  midiToHz,
  noteLabel,
  ratioToCents,
  tonicChoices,
  tonicHz,
} from '../../src/music/tuning/pitch';

describe('pitch', () => {
  it('converts notes to frequency at A4 = 440 Hz', () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(57)).toBeCloseTo(220, 10);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
    expect(midiToHz(49)).toBeCloseTo(138.5913, 3); // C#3
  });

  it('spans lower-octave C to higher-octave F#', () => {
    const choices = tonicChoices();
    expect(choices).toHaveLength(19);
    expect(noteLabel(choices[0]!)).toBe('C3');
    expect(noteLabel(choices.at(-1)!)).toBe('F#4');
    expect(midiToHz(TONIC_MIN_MIDI)).toBeCloseTo(130.81, 2);
    expect(midiToHz(TONIC_MAX_MIDI)).toBeCloseTo(369.99, 2);
  });

  it('applies fine tuning in cents', () => {
    expect(centsToRatio(1200)).toBeCloseTo(2, 12);
    expect(centsToRatio(100)).toBeCloseTo(2 ** (1 / 12), 12);
    expect(tonicHz(60, 100)).toBeCloseTo(midiToHz(61), 9);
    expect(tonicHz(60, -50)).toBeCloseTo(midiToHz(59.5), 9);
    expect(ratioToCents(centsToRatio(-37))).toBeCloseTo(-37, 9);
  });

  it('keeps the tonic in range', () => {
    expect(clampTonic(10)).toBe(TONIC_MIN_MIDI);
    expect(clampTonic(100)).toBe(TONIC_MAX_MIDI);
    expect(clampTonic(55.4)).toBe(55);
    expect(clampTonic(Number.NaN)).toBe(49);
  });

  it('describes pitch for display', () => {
    expect(describePitch(49, 0)).toBe('C#3 · 138.6 Hz');
    expect(describePitch(49, 12)).toMatch(/^C#3 \+12¢ · 139\.\d Hz$/);
    expect(describePitch(49, -5)).toMatch(/^C#3 −5¢/);
  });
});
