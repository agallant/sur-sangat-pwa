import { describe, expect, it } from 'vitest';
import { KNOWN_SOLLU, isKnownBol, resolveStrokes, strokesOf } from '../../src/music/tabla/bols';
import { AngaError, angaMarkers, kriyaLabel, kriyas, parseAngas } from '../../src/music/tabla/carnatic';
import { THEKAS, THEKA_GROUPS, thekaById } from '../../src/music/tabla/catalog';
import { NotationError, parseTheka } from '../../src/music/tabla/notation';
import { renderStroke, strokeDuration, isRinging } from '../../src/instruments/tabla/strokes';

describe('angas', () => {
  it('reads laghu, drutam, anudrutam and chapu groups', () => {
    expect(parseAngas('I4 O O')).toEqual([
      { kind: 'laghu', aksharas: 4 },
      { kind: 'drutam', aksharas: 2 },
      { kind: 'drutam', aksharas: 2 },
    ]);
    expect(parseAngas('I7 U O').map((a) => a.aksharas)).toEqual([7, 1, 2]);
    expect(parseAngas('C3 C2 C2').map((a) => a.kind)).toEqual(['chapu', 'chapu', 'chapu']);
    expect(() => parseAngas('I4 X')).toThrow(AngaError);
    expect(() => parseAngas('')).toThrow(AngaError);
  });

  it('gives Adi tala its gestures: clap and three finger counts, then clap-wave twice', () => {
    const k = kriyas(parseAngas('I4 O O')).map((x) => kriyaLabel(x).spoken);
    expect(k).toEqual(['clap', 'little finger', 'ring finger', 'middle finger', 'clap', 'wave', 'clap', 'wave']);
  });

  it('counts chapu groups with a clap on each group', () => {
    const k = kriyas(parseAngas('C3 C2 C2')).map((x) => x.kind);
    expect(k).toEqual(['clap', 'count', 'count', 'clap', 'count', 'clap', 'count']);
  });

  it('marks sam and numbers the other angas', () => {
    expect(angaMarkers(parseAngas('I4 O O'))).toEqual(['X', '2', '3']);
  });
});

describe('Carnatic talas in the catalogue', () => {
  const talas = THEKAS.filter((t) => t.tradition === 'carnatic');

  it('has the common talas, all in their own group', () => {
    expect(talas.map((t) => t.name)).toEqual(expect.arrayContaining(['Adi', 'Rupaka', 'Misra Chapu', 'Khanda Chapu', 'Tisra Triputa', 'Khanda Ata', 'Misra Jhampa']));
    expect(THEKA_GROUPS.find((g) => g.label.startsWith('Carnatic'))?.ids).toEqual(talas.map((t) => t.id));
  });

  it('fits each pattern to its angas, akshara for akshara', () => {
    for (const t of talas) {
      const angas = parseAngas(t.angas!);
      expect(t.parsed.vibhags.map((v) => v.matras.length), t.name).toEqual(angas.map((a) => a.aksharas));
    }
    const counts: Record<string, number> = { Adi: 8, Rupaka: 6, 'Misra Chapu': 7, 'Khanda Chapu': 5, 'Tisra Triputa': 7, 'Khanda Ata': 14, 'Misra Jhampa': 10 };
    for (const [name, n] of Object.entries(counts)) expect(talas.find((t) => t.name === name)!.parsed.matras.length).toBe(n);
  });

  it('labels every pattern a practice pattern, and says why', () => {
    for (const t of talas) {
      expect(t.provenance).toBe('practice');
      expect(t.note).toMatch(/no fixed theka/);
    }
  });

  it('accents sam', () => {
    for (const t of talas) expect(t.parsed.matras[0]!.bols[0]!.emphasis).toBe('accent');
  });
});

describe('mridangam syllables', () => {
  it('play on the mridangam strokes, not the tabla ones', () => {
    expect(resolveStrokes(['Dhi'], 0, 'carnatic')).toEqual({ dayan: 'din', bayan: null });
    expect(resolveStrokes(['Dhi'], 0)).toEqual({ dayan: 'tin', bayan: 'ge' }); // the tabla's Dhi has the bayan
    expect(resolveStrokes(['Thom'], 0, 'carnatic')).toEqual({ dayan: null, bayan: 'thom' });
    expect(resolveStrokes(['Nam'], 0, 'carnatic')).toEqual({ dayan: 'nam', bayan: null });
    expect(resolveStrokes(['Jham'], 0, 'carnatic')).toEqual({ dayan: 'nam', bayan: 'thom' });
    const { dayan, bayan } = strokesOf('carnatic');
    for (const s of KNOWN_SOLLU) {
      const r = resolveStrokes([s], 0, 'carnatic');
      if (r.dayan) expect(dayan).toContain(r.dayan);
      if (r.bayan) expect(bayan).toContain(r.bayan);
    }
  });

  it('are only understood in a Carnatic tala', () => {
    expect(isKnownBol('Thom', 'carnatic')).toBe(true);
    expect(isKnownBol('Thom')).toBe(false);
    expect(() => parseTheka('Tha Dhi Thom Nam', ['X'])).toThrow(NotationError);
    expect(parseTheka('Tha Dhi Thom Nam', ['X'], 'carnatic').tradition).toBe('carnatic');
    expect(thekaById('t00')!.parsed.tradition).toBe('hindustani');
  });
});

describe('mridangam strokes', () => {
  const SR = 8000;
  it('render finite, silent at both ends, with open strokes ringing and closed ones short', () => {
    for (const stroke of ['nam', 'din', 'chapu', 'ki', 'thom', 'tha'] as const) {
      const x = renderStroke({ stroke, hz: stroke === 'thom' || stroke === 'tha' ? 110 : 277, sampleRate: SR, seed: 3 });
      expect(x.length).toBe(Math.floor(strokeDuration(stroke) * SR));
      expect(x.every(Number.isFinite)).toBe(true);
      expect(Math.abs(x[0]!)).toBe(0);
      expect(Math.abs(x[x.length - 1]!)).toBe(0);
      expect(Math.max(...x.map(Math.abs))).toBeGreaterThan(0.3);
    }
    expect(isRinging('chapu')).toBe(true);
    expect(isRinging('ki')).toBe(false);
    // The left head's boom fades much faster than the tabla's Ge: no long bass tail.
    expect(strokeDuration('thom')).toBeLessThan(strokeDuration('ge'));
  });
});
