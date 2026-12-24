import { describe, expect, it } from 'vitest';
import {
  REFERENCE_A4_MAX,
  REFERENCE_A4_MIN,
  TONIC_MAX_MIDI,
  TONIC_MIN_MIDI,
  clampReferenceA4,
  centsToRatio,
  clampTonic,
  describePitch,
  midiToHz,
  noteLabel,
  ratioToCents,
  saHz,
  tonicChoices,
  tonicHz,
} from '../../src/music/tuning/pitch';
import { SWARAS, swaraRatio } from '../../src/music/tuning/intervals';

describe('pitch', () => {
  it('converts notes to frequency at A4 = 440 Hz', () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(57)).toBeCloseTo(220, 10);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
    expect(midiToHz(49)).toBeCloseTo(138.5913, 3); // C#3
  });

  it('spans A2 to B4', () => {
    const choices = tonicChoices();
    expect(choices).toHaveLength(27);
    expect(noteLabel(choices[0]!)).toBe('A2');
    expect(noteLabel(choices.at(-1)!)).toBe('B4');
    expect(midiToHz(TONIC_MIN_MIDI)).toBeCloseTo(110, 6);
    expect(midiToHz(TONIC_MAX_MIDI)).toBeCloseTo(493.88, 2);
  });

  it('follows the concert pitch, kept within 415–466 Hz', () => {
    expect(saHz({ tonic: 69, cents: 0, referenceA4: 432 })).toBe(432);
    expect(saHz({ tonic: 57, cents: 0, referenceA4: 442 })).toBeCloseTo(221, 9);
    expect(clampReferenceA4(400)).toBe(REFERENCE_A4_MIN);
    expect(clampReferenceA4(500)).toBe(REFERENCE_A4_MAX);
    expect(clampReferenceA4(441.6)).toBe(442);
    expect(clampReferenceA4(Number.NaN)).toBe(440);
  });

  it('tunes swaras just or equal-tempered', () => {
    expect(swaraRatio('P', 'just')).toBe(1.5);
    expect(swaraRatio('m', 'just')).toBeCloseTo(4 / 3, 12);
    expect(swaraRatio('P', 'equal')).toBeCloseTo(2 ** (7 / 12), 12);
    expect(swaraRatio('S', 'equal')).toBe(1);
    // Just and equal never differ by more than about a sixth of a semitone.
    for (const s of SWARAS) expect(Math.abs(ratioToCents(swaraRatio(s, 'just') / swaraRatio(s, 'equal')))).toBeLessThan(18);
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
