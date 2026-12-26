import { describe, expect, it } from 'vitest';
import { resolveStrokes } from '../../src/music/tabla/bols';
import { THEKAS, THEKA_GROUPS, THEKA_SPECS, thekaById } from '../../src/music/tabla/catalog';
import { DEFAULT_TABLA, sanitizeTabla, tablaPitch, teepActive, teepAvailable } from '../../src/music/tabla/config';
import { NotationError, formatEnding, formatTheka, parseEnding, parseMatra, parseTheka } from '../../src/music/tabla/notation';
import { TaalSequencer, type StrokeEvent } from '../../src/music/tabla/sequencer';
import {
  DEFAULT_LAYA_THRESHOLDS,
  DEFAULT_RAMP,
  TEMPO_MAX,
  TEMPO_MIN,
  clampTempo,
  layaFor,
  layaRange,
  sanitizeLayaThresholds,
  sanitizeRamp,
  tapTempo,
} from '../../src/music/tabla/tempo';
import { ratioToCents, tonicHz, type Tuning } from '../../src/music/tuning/pitch';

const TEEN = parseTheka('Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha', ['X', '2', '0', '3']);

describe('theka notation', () => {
  it('parses vibhags, matras and markers', () => {
    expect(TEEN.matras).toHaveLength(16);
    expect(TEEN.vibhagStarts).toEqual([0, 4, 8, 12]);
    expect(TEEN.vibhags.map((v) => v.marker)).toEqual(['X', '2', '0', '3']);
    expect(TEEN.matras[9]!.bols).toEqual([{ bol: 'Tin', emphasis: 'normal' }]);
  });

  it('splits compound bols into strokes within one matra', () => {
    expect(parseMatra('TiRaKiTa').bols.map((b) => b.bol)).toEqual(['Ti', 'Ra', 'Ki', 'Ta']);
    expect(parseMatra('DhaGe').bols.map((b) => b.bol)).toEqual(['Dha', 'Ge']);
    expect(parseMatra('S-Dha').bols.map((b) => b.bol)).toEqual([null, 'Dha']);
  });

  it('reads rests, accents and soft strokes, and normalizes spelling', () => {
    expect(parseMatra('S').bols).toEqual([{ bol: null, emphasis: 'normal' }]);
    expect(parseMatra('-').bols).toEqual([{ bol: null, emphasis: 'normal' }]);
    expect(parseMatra('Dha^').bols).toEqual([{ bol: 'Dha', emphasis: 'accent' }]);
    expect(parseMatra('dhin_').bols).toEqual([{ bol: 'Dhin', emphasis: 'soft' }]);
  });

  it('rejects mistakes with a readable message', () => {
    expect(() => parseMatra('Xyz')).toThrow(NotationError);
    expect(() => parseTheka('Dha Dhin | Na', ['X'])).toThrow(/2 vibhags but 1 markers/);
    expect(() => parseTheka('Dha | Na', ['2', 'X'])).toThrow(/first vibhag/);
    expect(() => parseTheka('Dha | Na', ['X', 'X'])).toThrow(/Only the first/);
    expect(() => parseTheka('Dha || Na', ['X', '0', '2'])).toThrow(/at least one matra/);
    expect(() => parseTheka('S S | S', ['X', '0'])).toThrow(/no strokes/);
    expect(() => parseTheka('Dha | Na', ['X', 'Q'])).toThrow(/marker/);
  });

  it('formats back to notation that parses to the same theka', () => {
    for (const t of THEKAS) {
      const text = formatTheka(t.parsed);
      expect(parseTheka(text, t.markers, t.tradition)).toEqual(t.parsed);
    }
  });
});

describe('bols to strokes', () => {
  it('maps the basic bols to dayan and bayan strokes', () => {
    expect(resolveStrokes(['Dha'], 0)).toEqual({ dayan: 'na', bayan: 'ge' });
    expect(resolveStrokes(['Dhin'], 0)).toEqual({ dayan: 'tin', bayan: 'ge' });
    expect(resolveStrokes(['Tin'], 0)).toEqual({ dayan: 'tin', bayan: null });
    expect(resolveStrokes(['Na'], 0)).toEqual({ dayan: 'na', bayan: null });
    expect(resolveStrokes(['Tu'], 0)).toEqual({ dayan: 'tun', bayan: null });
    expect(resolveStrokes(['Ka'], 0)).toEqual({ dayan: null, bayan: 'ka' });
    expect(resolveStrokes(['Ge'], 0)).toEqual({ dayan: null, bayan: 'ge' });
    expect(resolveStrokes([null], 0)).toEqual({ dayan: null, bayan: null });
  });

  it('plays Ti and Ta as closed strokes in fast phrases', () => {
    const tirakita = ['Ti', 'Ra', 'Ki', 'Ta'];
    expect(tirakita.map((_, i) => resolveStrokes(tirakita, i))).toEqual([
      { dayan: 'te', bayan: null },
      { dayan: 'ra', bayan: null },
      { dayan: null, bayan: 'ka' },
      { dayan: 'te', bayan: null },
    ]);
    // On its own, "Ti" (as in Jhaptaal's "Ti Na") is the open Tin stroke.
    expect(resolveStrokes(['Ti'], 0).dayan).toBe('tin');
    expect(resolveStrokes(['Ta'], 0).dayan).toBe('na');
  });
});

describe('tempo and laya', () => {
  it('clamps tempo to 10–600 whole matras per minute', () => {
    expect(clampTempo(5)).toBe(TEMPO_MIN);
    expect(clampTempo(1000)).toBe(TEMPO_MAX);
    expect(clampTempo(99.6)).toBe(100);
    expect(clampTempo(Number.NaN)).toBe(80);
  });

  it('classifies laya by the default thresholds', () => {
    expect(layaFor(10)).toBe('ati-vilambit');
    expect(layaFor(29)).toBe('ati-vilambit');
    expect(layaFor(30)).toBe('vilambit');
    expect(layaFor(69)).toBe('vilambit');
    expect(layaFor(70)).toBe('madhya');
    expect(layaFor(159)).toBe('madhya');
    expect(layaFor(160)).toBe('drut');
    expect(layaFor(600)).toBe('drut');
  });

  it('uses custom thresholds and reports ranges', () => {
    expect(layaFor(50, [40, 90, 200])).toBe('vilambit');
    expect(layaFor(95, [40, 90, 200])).toBe('madhya');
    expect(layaRange('madhya')).toEqual({ min: 70, max: 159 });
    expect(layaRange('ati-vilambit')).toEqual({ min: 10, max: 29 });
    expect(layaRange('drut')).toEqual({ min: 160, max: null });
  });

  it('accepts only increasing in-range thresholds', () => {
    expect(sanitizeLayaThresholds([40, 90, 200])).toEqual([40, 90, 200]);
    expect(sanitizeLayaThresholds([90, 40, 200])).toEqual(DEFAULT_LAYA_THRESHOLDS);
    expect(sanitizeLayaThresholds([10, 40, 200])).toEqual(DEFAULT_LAYA_THRESHOLDS);
    expect(sanitizeLayaThresholds([40, 90, 700])).toEqual(DEFAULT_LAYA_THRESHOLDS);
    expect(sanitizeLayaThresholds('x')).toEqual(DEFAULT_LAYA_THRESHOLDS);
  });
});

describe('theka catalog', () => {
  it('has the 60 entries numbered as on the reference device', () => {
    const numbers = THEKA_SPECS.map((t) => Number(t.number));
    const expected = [
      ...Array.from({ length: 17 }, (_, i) => i),
      ...Array.from({ length: 6 }, (_, i) => 20 + i),
      ...Array.from({ length: 4 }, (_, i) => 30 + i),
      ...Array.from({ length: 8 }, (_, i) => 40 + i),
      ...Array.from({ length: 10 }, (_, i) => 50 + i),
      ...Array.from({ length: 15 }, (_, i) => 60 + i),
    ];
    expect(numbers).toEqual(expected);
    expect(THEKA_SPECS).toHaveLength(60);
    expect(new Set(THEKAS.map((t) => t.id)).size).toBe(THEKAS.length);
    expect(THEKA_GROUPS.flatMap((g) => g.ids)).toEqual(THEKAS.map((t) => t.id));
  });

  it('gives each taal its standard matra count', () => {
    const counts: Record<string, number> = {
      Teentaal: 16,
      Tilwada: 16,
      'Addha Teentaal': 16,
      Deepchandi: 14,
      Dhamar: 14,
      'Ada Chautal': 14,
      Jhoomra: 14,
      Rupak: 7,
      Teevra: 7,
      Ektaal: 12,
      Chautal: 12,
      Jhaptaal: 10,
      Sooltaal: 10,
      Keherwa: 8,
      Dadra: 6,
      Jat: 16,
    };
    for (const t of THEKAS) {
      if (t.taal in counts) expect(t.parsed.matras.length, t.name).toBe(counts[t.taal]);
    }
  });

  it('marks every entry traditional or practice, and explains each practice pattern', () => {
    for (const t of THEKAS) {
      expect(['traditional', 'practice']).toContain(t.provenance);
      if (t.provenance === 'practice') expect(t.note, t.name).toMatch(/practice pattern/i);
      expect(t.defaultTempo).toBeGreaterThanOrEqual(TEMPO_MIN);
      expect(t.defaultTempo).toBeLessThanOrEqual(TEMPO_MAX);
    }
    expect(thekaById('t00')!.notation).toBe('Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha');
    expect(thekaById('t00')!.provenance).toBe('traditional');
    expect(thekaById('t20')!.parsed.vibhags[0]!.marker).toBe('0'); // Rupak: sam on khali
  });
});

function collect(seq: TaalSequencer, until: number, step = 0.05) {
  const strokes: StrokeEvent[] = [];
  const beats: ReturnType<TaalSequencer['advance']>['beats'] = [];
  for (let t = step; t <= until + 1e-9; t += step) {
    const out = seq.advance(t);
    strokes.push(...out.strokes);
    beats.push(...out.beats);
  }
  return { strokes, beats };
}

describe('TaalSequencer', () => {
  it('places one matra every 60/tempo seconds, starting at sam', () => {
    const seq = new TaalSequencer(TEEN, 120, 1);
    const { beats, strokes } = collect(seq, 9);
    expect(beats[0]).toMatchObject({ time: 1, matra: 0, cycle: 0, marker: 'X' });
    beats.forEach((b, i) => expect(b.time).toBeCloseTo(1 + i * 0.5, 9));
    expect(strokes[0]).toMatchObject({ bol: 'Dha', dayan: 'na', bayan: 'ge', matra: 0 });
    expect(beats[8]!.marker).toBe('0');
    expect(beats[1]!.marker).toBeNull();
  });

  it('wraps to sam after the last matra and counts cycles', () => {
    const seq = new TaalSequencer(TEEN, 600, 0);
    const { beats } = collect(seq, 3.3);
    expect(beats[16]).toMatchObject({ matra: 0, cycle: 1 });
    expect(beats[32]).toMatchObject({ matra: 0, cycle: 2 });
  });

  it('divides a matra evenly among its bols, and skips rests', () => {
    const theka = parseTheka('TiRaKiTa S-Dha | Na', ['X', '0']);
    const seq = new TaalSequencer(theka, 60, 0);
    const { strokes } = collect(seq, 2.9);
    expect(strokes.slice(0, 6).map((s) => [s.bol, s.time])).toEqual([
      ['Ti', 0],
      ['Ra', 0.25],
      ['Ki', 0.5],
      ['Ta', 0.75],
      ['Dha', 1.5],
      ['Na', 2],
    ]);
  });

  it('never drifts, however long it plays', () => {
    const seq = new TaalSequencer(TEEN, 137, 0);
    // About 3 hours, in scheduler-sized steps.
    let last = null as null | { time: number; matra: number; cycle: number };
    for (let t = 0.1; t < 3 * 3600; t += 0.1) {
      const { beats } = seq.advance(t);
      if (beats.length) last = beats[beats.length - 1]!;
    }
    const index = last!.cycle * 16 + last!.matra;
    expect(last!.time).toBeCloseTo((index * 60) / 137, 6);
  });

  it('changes tempo smoothly while playing, without restarting the cycle', () => {
    const seq = new TaalSequencer(TEEN, 60, 0);
    const first = collect(seq, 2.5);
    expect(first.beats.map((b) => b.time)).toEqual([0, 1, 2]);
    seq.setTempo(120, 2.5);
    const later = seq.advance(5);
    // Beat 3 was due at 3.0 at the old tempo; half a beat had passed at 2.5, so it now lands at 2.75.
    expect(later.beats[0]).toMatchObject({ matra: 3 });
    expect(later.beats[0]!.time).toBeCloseTo(2.75, 9);
    expect(later.beats[1]!.time).toBeCloseTo(3.25, 9);
    expect(later.beats[1]!.matra).toBe(4);
  });

  it('keeps strokes already scheduled when the tempo changes', () => {
    const seq = new TaalSequencer(TEEN, 60, 0);
    seq.advance(3.2); // matras 0–3 scheduled (the last at 3.0)
    seq.setTempo(30, 1); // "now" is behind what was scheduled
    const { beats } = seq.advance(10);
    // The next beat follows the last scheduled one (3.0) by the new matra length, 2 s.
    expect(beats[0]!.time).toBeCloseTo(5, 9);
  });

  it('switches theka at the next matra, starting from its sam', () => {
    const seq = new TaalSequencer(TEEN, 60, 0);
    seq.advance(1.5);
    const dadra = parseTheka('Dha Dhi Na | Dha Ti Na', ['X', '0']);
    seq.setTheka(dadra);
    const { beats } = seq.advance(4.5);
    expect(beats.map((b) => [b.time, b.matra, b.bols.join('')])).toEqual([
      [2, 0, 'Dha'],
      [3, 1, 'Dhi'],
      [4, 2, 'Na'],
    ]);
    // A switch mid-cycle starts a new cycle, and the beats say which theka they belong to.
    expect(beats[0]!.cycle).toBe(1);
    expect(beats.every((b) => b.theka === dadra)).toBe(true);
  });

  it('counts a switch at the end of a cycle as one new cycle, not two', () => {
    const seq = new TaalSequencer(TEEN, 60, 0);
    seq.advance(15.5); // matra 16 (at 15 s) is scheduled; the cycle has wrapped
    const dadra = parseTheka('Dha Dhi Na | Dha Ti Na', ['X', '0']);
    seq.setTheka(dadra);
    const { beats } = seq.advance(16.5);
    expect(beats).toHaveLength(1);
    expect(beats[0]).toMatchObject({ time: 16, matra: 0, cycle: 1 });
    expect(beats[0]!.theka).toBe(dadra);
  });

  it('stays on the current theka when another is chosen and then the current one again', () => {
    const a = parseTheka('TiRaKiTa Dha | Na Na', ['X', '0']);
    const b = parseTheka('Dha Dhi Na', ['X']);
    const seq = new TaalSequencer(a, 60, 0);
    seq.advance(0.3); // inside the compound first matra, so a switch has to wait
    seq.setTheka(b);
    seq.setTheka(a);
    const { beats } = seq.advance(6);
    expect(beats.length).toBeGreaterThan(4);
    expect(beats.every((x) => x.theka === a)).toBe(true);
  });

  it('keeps the current matra length true after a tempo change, for the beat display', () => {
    const seq = new TaalSequencer(TEEN, 60, 0);
    const { beats } = collect(seq, 2.2);
    const current = beats.at(-1)!;
    expect(current).toMatchObject({ time: 2, duration: 1 });
    seq.setTempo(120, 2.5);
    // Half the matra was left at 2.5 s; at double speed it ends at 2.75 s.
    expect(current.duration).toBeCloseTo(0.75, 9);
    const next = seq.advance(3).beats[0]!;
    expect(next.time).toBeCloseTo(current.time + current.duration, 9);
    expect(next.duration).toBeCloseTo(0.5, 9);
  });

  it('plays sam strongest and fillers softer', () => {
    const seq = new TaalSequencer(parseTheka('Dha DhaGe | Na^ Na_', ['X', '0']), 60, 0);
    const { strokes } = collect(seq, 3.9);
    const v = Object.fromEntries(strokes.slice(0, 5).map((s, i) => [i, s.velocity]));
    expect(v[0]).toBe(1); // sam
    expect(v[2]).toBeLessThan(v[1]!); // "Ge", the second bol of a matra
    expect(v[3]).toBeGreaterThan(v[4]!); // accented vs soft
  });
});

describe('tap tempo', () => {
  it('averages the last few taps', () => {
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 0.5])).toBe(120);
    expect(tapTempo([0, 0.5, 1.02, 1.5, 2.01])).toBe(119);
    // Only the last six taps count.
    expect(tapTempo([0, 1, 2, 2.5, 3, 3.5, 4, 4.5, 5])).toBe(120);
  });

  it('starts again after a pause', () => {
    expect(tapTempo([0, 1, 2, 10, 10.25])).toBe(240);
    expect(tapTempo([0, 1, 2, 10])).toBeNull();
  });

  it('stays in the tempo range', () => {
    expect(tapTempo([0, 0.01])).toBe(600);
    expect(tapTempo([0, 2.4, 4.8])).toBe(25);
  });
});

describe('practice settings', () => {
  it('sanitizes the ramp and count-in', () => {
    expect(sanitizeRamp(undefined)).toEqual(DEFAULT_RAMP);
    expect(sanitizeRamp({ on: true, step: 50, every: 0, target: 9999 })).toEqual({ on: true, step: 20, every: 1, target: 600 });
    const known = () => true;
    expect(sanitizeTabla({ countIn: 4 }, known).countIn).toBe(4);
    expect(sanitizeTabla({ countIn: 5 }, known).countIn).toBe(0);
    expect(sanitizeTabla({}, known).ramp).toEqual(DEFAULT_RAMP);
  });
});

describe('tempo ramp', () => {
  // Four matras of one bol each: a cycle lasts 4 beats.
  const four = () => parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);

  it('steps the tempo exactly at sam every N cycles until the target', () => {
    const seq = new TaalSequencer(four(), 60, 0);
    seq.setRamp({ step: 30, everyCycles: 2, target: 120 });
    const { beats } = collect(seq, 30, 0.07);
    const sams = beats.filter((b) => b.matra === 0);
    expect(sams.map((b) => b.tempo).slice(0, 6)).toEqual([60, 60, 90, 90, 120, 120]);
    // Cycles 0 and 1 at 60 (8 s), then cycles 2 and 3 at 90 (2 × 4 × 2/3 s).
    expect(sams[2]!.time).toBeCloseTo(8, 9);
    expect(sams[4]!.time).toBeCloseTo(8 + 16 / 3, 9);
    // Each matra lasts 60/tempo of its cycle, with no drift.
    const third = beats.filter((b) => b.cycle === 2);
    for (let i = 1; i < third.length; i++) expect(third[i]!.time - third[i - 1]!.time).toBeCloseTo(60 / 90, 9);
    expect(seq.ramping).toBe(false);
  });

  it('gives the time of any beat position on the clock the strokes use, across tempo changes', () => {
    // A ramp from 60 to 120 at the second sam (beat 4, at 4 s), then 120 to 60 at 4.5 s.
    const seq = new TaalSequencer(four(), 60, 0);
    seq.setRamp({ step: 60, everyCycles: 1, target: 120 });
    const { beats } = seq.advance(4.1);
    expect(beats.map((b) => b.position)).toEqual([0, 1, 2, 3, 4]);
    // Before the step, positions keep the old tempo; after it, the new one.
    expect(seq.timeAt(3.5)).toBeCloseTo(3.5, 9);
    expect(seq.timeAt(5)).toBeCloseTo(4.5, 9);
    seq.setTempo(60, 4.5);
    // Position 5 is now at 4.5 s; later positions are a second apart, earlier ones half a second.
    expect(seq.timeAt(4.5)).toBeCloseTo(4.25, 9);
    expect(seq.timeAt(6)).toBeCloseTo(5.5, 9);
    expect(seq.advance(5.6).beats.map((b) => b.time)).toEqual([expect.closeTo(4.5, 9), expect.closeTo(5.5, 9)]);
  });

  it('keeps that clock true for every matra handed out in one call, across several ramp steps', () => {
    // A cycle of 4 beats at 240 lasts a second; one late call reaches several sams, each with a
    // ramp step. Every matra of the call keeps its time on the clock.
    const seq = new TaalSequencer(four(), 240, 0);
    seq.setRamp({ step: 20, everyCycles: 1, target: 300 });
    const { beats } = seq.advance(3);
    expect(new Set(beats.map((b) => b.tempo)).size).toBeGreaterThanOrEqual(3);
    for (const b of beats) expect(seq.timeAt(b.position)).toBeCloseTo(b.time, 9);
    // Earlier anchors are let go once no later call can ask about them.
    seq.advance(6);
    const { beats: later } = seq.advance(6.5);
    for (const b of later) expect(seq.timeAt(b.position)).toBeCloseTo(b.time, 9);
  });

  it('keeps the anchor a later call can still ask about, across a manual change between calls', () => {
    // Beat 1 at 1 s is the last handed out; at 1.25 s the tempo doubles. Position 1.1 (a pending
    // split note, say) was at 1.1 s before the change and stays there after the next call.
    const seq = new TaalSequencer(four(), 60, 0);
    seq.advance(1.25);
    seq.setTempo(120, 1.25);
    seq.advance(1.3);
    expect(seq.timeAt(1.1)).toBeCloseTo(1.1, 9);
    expect(seq.timeAt(2)).toBeCloseTo(1.625, 9);
  });

  it('replaces a tempo change set to start later when another comes before it', () => {
    // At 1.4 s (last beat at 1 s) a change to 600 is set for 1.5 s; then, still at 1.4 s, back to
    // 60. The first never took effect, so position 1.4 stays at 1.4 s and beat 2 at 2 s.
    const seq = new TaalSequencer(four(), 60, 0);
    const beat = seq.advance(1.4).beats[1]!;
    seq.setTempo(600, 1.5);
    expect(seq.timeAt(2)).toBeCloseTo(1.55, 9);
    expect(beat.duration).toBeCloseTo(0.55, 9);
    seq.setTempo(60, 1.4);
    expect(seq.timeAt(1.4)).toBeCloseTo(1.4, 9);
    expect(seq.timeAt(2)).toBeCloseTo(2, 9);
    // The matra in progress (beat 1, from 1 s) lasts its full second again.
    expect(beat.duration).toBeCloseTo(1, 9);
    // And to a third tempo, from 1.4 s.
    seq.setTempo(120, 1.4);
    expect(seq.timeAt(2)).toBeCloseTo(1.7, 9);
  });

  it('steps down toward a slower target, and never past it', () => {
    const seq = new TaalSequencer(four(), 100, 0);
    seq.setRamp({ step: 30, everyCycles: 1, target: 50 });
    const { beats } = collect(seq, 40, 0.05);
    expect(beats.filter((b) => b.matra === 0).map((b) => b.tempo).slice(0, 4)).toEqual([100, 70, 50, 50]);
  });

  it('lands on the same times however the scheduling windows fall', () => {
    const a = new TaalSequencer(four(), 60, 0);
    const b = new TaalSequencer(four(), 60, 0);
    a.setRamp({ step: 7, everyCycles: 1, target: 200 });
    b.setRamp({ step: 7, everyCycles: 1, target: 200 });
    const ta = collect(a, 20, 0.013).strokes.map((x) => x.time);
    const tb = collect(b, 20, 0.29).strokes.map((x) => x.time);
    const n = Math.min(ta.length, tb.length);
    expect(n).toBeGreaterThan(20);
    for (let i = 0; i < n; i++) expect(ta[i]).toBeCloseTo(tb[i]!, 9);
  });

  it('stops when cleared, and counts afresh when set again', () => {
    const seq = new TaalSequencer(four(), 60, 0);
    seq.setRamp({ step: 10, everyCycles: 1, target: 200 });
    collect(seq, 4.5);
    expect(seq.currentTempo).toBe(70);
    seq.setRamp(null);
    collect(seq, 20);
    expect(seq.currentTempo).toBe(70);
    expect(seq.ramping).toBe(false);
  });
});

describe('ending variations', () => {
  const keherwa = () => parseTheka('Dha Ge Na Ti | Na Ka Dhi Na', ['X', '0']);

  it('parses an ending for the end of the cycle, and refuses one that cannot play', () => {
    const ending = parseEnding('TiRaKiTa^ | Dha', 2, 8);
    expect(ending.every).toBe(2);
    expect(ending.matras.map((m) => m.bols.map((b) => b.bol).join(''))).toEqual(['TiRaKiTa', 'Dha']);
    expect(formatEnding(ending)).toBe('TiRaKiTa^ Dha');
    expect(() => parseEnding('', 2, 8)).toThrow(/at least one matra/);
    expect(() => parseEnding('Dha '.repeat(9), 2, 8)).toThrow(/9 matras but the cycle only 8/);
    expect(() => parseEnding('Dha', 3, 8)).toThrow(/every 1, 2, 4 or 8/);
    expect(() => parseEnding('S S', 1, 8)).toThrow(/no strokes/);
    expect(() => parseEnding('Dha Zap', 1, 8)).toThrow(NotationError);
  });

  it('plays the ending in place of the last matras on every n-th cycle, and the theka otherwise', () => {
    const theka = keherwa();
    theka.ending = parseEnding('TiRaKiTa Dha', 2, 8);
    const seq = new TaalSequencer(theka, 60, 0);
    // Four cycles of 8 matras at one matra a second.
    const { strokes, beats } = seq.advance(32 - 1e-6);
    const lastTwo = (cycle: number) =>
      strokes
        .filter((s) => s.cycle === cycle && s.matra >= 6)
        .map((s) => s.bol)
        .join(' ');
    expect(lastTwo(0)).toBe('Dhi Na');
    expect(lastTwo(1)).toBe('Ti Ra Ki Ta Dha');
    expect(lastTwo(2)).toBe('Dhi Na');
    expect(lastTwo(3)).toBe('Ti Ra Ki Ta Dha');
    expect(beats.filter((b) => b.varied).map((b) => `${b.cycle}:${b.matra}`)).toEqual(['1:6', '1:7', '3:6', '3:7']);
    expect(beats.find((b) => b.cycle === 1 && b.matra === 6)!.bols).toEqual(['Ti', 'Ra', 'Ki', 'Ta']);
    // The four strokes of TiRaKiTa share the matra evenly, with no drift into sam.
    const tirakita = strokes.filter((s) => s.cycle === 1 && s.matra === 6).map((s) => s.time);
    expect(tirakita).toEqual([14, 14.25, 14.5, 14.75]);
    expect(strokes.find((s) => s.cycle === 2 && s.matra === 0)!.time).toBe(16);
  });
});

describe('tabla config and pitch', () => {
  const at = (tonic: number, extra: Partial<Tuning> = {}): Tuning => ({ tonic, cents: 0, referenceA4: 440, temperament: 'just', ...extra });

  it('tunes the dayan to Sa, an octave up with teep for low tonics', () => {
    const c3 = tonicHz(48);
    expect(tablaPitch(at(48), false, 0).dayanHz).toBeCloseTo(c3, 6);
    expect(tablaPitch(at(48), true, 0).dayanHz).toBeCloseTo(c3 * 2, 6);
    // Above F#3, teep doesn't apply.
    expect(teepAvailable(54)).toBe(true);
    expect(teepAvailable(55)).toBe(false);
    expect(tablaPitch(at(60), true, 0).dayanHz).toBeCloseTo(tonicHz(60), 6);
  });

  it('always plays an octave up below C3', () => {
    expect(teepActive(47, false)).toBe(true);
    expect(tablaPitch(at(45), false, 0).dayanHz).toBeCloseTo(220, 6); // A2 → A3
    expect(teepActive(48, false)).toBe(false);
  });

  it('follows the concert pitch', () => {
    expect(tablaPitch(at(57, { referenceA4: 432 }), false, 0).dayanHz).toBeCloseTo(216, 6);
  });

  it('keeps the bayan in the bass register near Pa, and follows its tuning', () => {
    for (let midi = 45; midi <= 71; midi++) {
      const { dayanHz, bayanHz } = tablaPitch(at(midi), true, 0);
      expect(bayanHz).toBeGreaterThanOrEqual(70);
      expect(bayanHz).toBeLessThan(140);
      // Pa of the dayan, in some octave.
      const octaves = Math.log2((dayanHz * 1.5) / bayanHz);
      expect(octaves).toBeCloseTo(Math.round(octaves), 9);
    }
    const base = tablaPitch(at(49), true, 0).bayanHz;
    expect(tablaPitch(at(49), true, 2).bayanHz / base).toBeCloseTo(2 ** (2 / 12), 9);
    const equal = tablaPitch(at(49, { temperament: 'equal' }), true, 0).bayanHz;
    expect(ratioToCents(base / equal)).toBeCloseTo(1.955, 2); // a just fifth is 2¢ wider
  });

  it('sanitizes stored config, falling back per field', () => {
    const known = (id: string) => thekaById(id) !== undefined;
    expect(sanitizeTabla(undefined, known)).toEqual(DEFAULT_TABLA);
    const c = sanitizeTabla({ thekaId: 'nope', tempo: 9999, dayan: -5, bayanTune: 3.4, teep: 'yes', layaThresholds: [40, 80, 200] }, known);
    expect(c).toMatchObject({ thekaId: 't00', tempo: 600, dayan: 0, bayanTune: 3, teep: DEFAULT_TABLA.teep, layaThresholds: [40, 80, 200] });
    expect(sanitizeTabla({ thekaId: 't40' }, known).thekaId).toBe('t40');
  });
});

describe('docs/TAALS.md', () => {
  it('lists every catalog entry with its matra count and source', async () => {
    const { readFileSync } = await import('node:fs');
    const doc = readFileSync(new URL('../../docs/TAALS.md', import.meta.url), 'utf8');
    for (const t of THEKAS) {
      const row = doc.split('\n').find((l) => l.startsWith(`| ${t.number} | ${t.name} |`));
      expect(row, t.name).toBeDefined();
      expect(row).toContain(`| ${t.parsed.matras.length} (`);
      expect(row).toContain(t.provenance === 'traditional' ? '| Traditional |' : '| Practice |');
    }
  });
});
