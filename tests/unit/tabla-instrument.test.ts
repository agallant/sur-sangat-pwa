import { describe, expect, it, vi } from 'vitest';
import { AudioContextManager } from '../../src/audio/AudioContextManager';
import { AudioEngine } from '../../src/audio/AudioEngine';
import { LookaheadClock } from '../../src/audio/scheduling/LookaheadClock';
import { GE_BEND_SPREAD, STROKE_VARIANTS, TablaInstrument, toneCutoffHz, type StrokeRenderer } from '../../src/instruments/tabla/TablaInstrument';
import { inlineStrokeRenderer } from '../../src/instruments/tabla/renderer';
import { InlineRenderer } from '../../src/audio/render/OfflineRenderer';
import { bendShape, contactSpectrum, renderStroke, strokeDuration, strokeSteps, type StrokeKind, type StrokeRenderParams } from '../../src/instruments/tabla/strokes';
import { TanpuraInstrument } from '../../src/instruments/tanpura/TanpuraInstrument';
import { inlineStringRenderer } from '../../src/instruments/tanpura/renderer';
import { BAYAN_STROKES, DAYAN_STROKES } from '../../src/music/tabla/bols';
import { thekaById } from '../../src/music/tabla/catalog';
import { DEFAULT_TABLA, bayanBendCents, type TablaConfig } from '../../src/music/tabla/config';
import { parseTheka } from '../../src/music/tabla/notation';
import { FakeAudioContext, type FakeBiquad, type FakeBufferSource, type FakeGain } from '../fakes/fakeAudioContext';
import { ManualTicker } from '../fakes/manualTicker';

const SR = 8000;

function energy(x: Float32Array, from: number, to: number): number {
  let e = 0;
  for (let i = Math.floor(from * SR); i < Math.min(x.length, Math.floor(to * SR)); i++) e += x[i]! * x[i]!;
  return e;
}

describe('renderStroke', () => {
  it('is deterministic, finite, starts and ends silent', () => {
    for (const stroke of ['na', 'tin', 'tun', 'te', 'ra', 'ge', 'ka'] as StrokeKind[]) {
      const p = { stroke, hz: 277, sampleRate: SR, seed: 5 };
      const a = renderStroke(p);
      expect(a).toEqual(renderStroke(p));
      expect(a.length).toBe(Math.floor(strokeDuration(stroke) * SR));
      expect(Math.abs(a[0]!)).toBe(0);
      expect(Math.abs(a[a.length - 1]!)).toBe(0);
      expect(a.every(Number.isFinite)).toBe(true);
      expect(Math.max(...a.map(Math.abs))).toBeGreaterThan(0.3);
    }
  });

  it('renders the same samples in steps, pausing between modes', () => {
    const p = { stroke: 'na' as const, hz: 277, sampleRate: SR, seed: 4 };
    const steps = strokeSteps(p);
    let pauses = 0;
    let r = steps.next();
    while (!r.done) {
      pauses++;
      r = steps.next();
    }
    expect(pauses).toBeGreaterThan(3);
    expect(r.value).toEqual(renderStroke(p));
  });

  it('varies between seeds', () => {
    const p = { stroke: 'na' as const, hz: 277, sampleRate: SR };
    expect(renderStroke({ ...p, seed: 1 })).not.toEqual(renderStroke({ ...p, seed: 2 }));
  });

  it('lets open strokes ring and damps closed ones', () => {
    const tin = renderStroke({ stroke: 'tin', hz: 277, sampleRate: SR, seed: 1 });
    const te = renderStroke({ stroke: 'te', hz: 277, sampleRate: SR, seed: 1 });
    const ge = renderStroke({ stroke: 'ge', hz: 100, sampleRate: SR, seed: 1 });
    const ka = renderStroke({ stroke: 'ka', hz: 100, sampleRate: SR, seed: 1 });
    // Share of the energy after the first 150 ms.
    const tail = (x: Float32Array) => energy(x, 0.15, 3) / energy(x, 0, 3);
    expect(tail(tin)).toBeGreaterThan(0.3);
    expect(tail(ge)).toBeGreaterThan(0.3);
    expect(tail(te)).toBeLessThan(0.02);
    expect(tail(ka)).toBeLessThan(0.02);
  });

  it('sounds at the drum pitch (the dayan is tuned)', () => {
    const hz = 250; // a whole number of cycles in the analysis window
    const x = renderStroke({ stroke: 'tun', hz, sampleRate: SR, seed: 1 });
    const power = (f: number) => {
      let re = 0;
      let im = 0;
      const start = Math.floor(0.2 * SR);
      const n = 1600;
      for (let j = 0; j < n; j++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n);
        re += x[start + j]! * w * Math.cos((2 * Math.PI * f * j) / SR);
        im += x[start + j]! * w * Math.sin((2 * Math.PI * f * j) / SR);
      }
      return re * re + im * im;
    };
    expect(power(hz)).toBeGreaterThan(power(hz * 1.5) * 20);
    expect(power(hz)).toBeGreaterThan(power(hz * 0.75) * 20);
  });
});

describe('stroke detail', () => {
  const HI = 48000;
  /** Strength of frequency `f` in a Hann window of `w` seconds starting at `t`. */
  function level(x: Float32Array, f: number, t: number, w = 0.05): number {
    const start = Math.floor(t * HI);
    const n = Math.floor(w * HI);
    let re = 0;
    let im = 0;
    for (let j = 0; j < n; j++) {
      const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n);
      re += x[start + j]! * h * Math.cos((2 * Math.PI * f * j) / HI);
      im += x[start + j]! * h * Math.sin((2 * Math.PI * f * j) / HI);
    }
    return Math.hypot(re, im);
  }
  /** Frequency with the most energy near `around` (±40%), in 1-cent steps. */
  function peakHz(x: Float32Array, around: number, t: number): number {
    let best = 0;
    let bestHz = around;
    for (let c = -600; c <= 600; c++) {
      const f = around * 2 ** (c / 1200);
      const l = level(x, f, t, 0.08);
      if (l > best) {
        best = l;
        bestHz = f;
      }
    }
    return bestHz;
  }
  const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

  it('glides the Ge up as the hand presses the bayan, by the amount asked', () => {
    const flat = renderStroke({ stroke: 'ge', hz: 100, sampleRate: HI, seed: 3 });
    const pressed = renderStroke({ stroke: 'ge', hz: 100, sampleRate: HI, seed: 3, bend: 150 });
    expect(Math.abs(cents(peakHz(flat, 100, 0.5), 100))).toBeLessThan(15);
    const late = cents(peakHz(pressed, 100, 0.5), 100);
    expect(late).toBeGreaterThan(100); // 150 cents, ±25% per variant
    expect(late).toBeLessThan(200);
    // It rises: lower soon after the strike than later.
    expect(cents(peakHz(pressed, 100, 0.1), 100)).toBeLessThan(late - 30);
    expect(bendShape(0)).toBe(0);
    expect(bendShape(2)).toBeCloseTo(1, 6);
  });

  it('only the Ge glides', () => {
    expect(renderStroke({ stroke: 'ka', hz: 100, sampleRate: SR, seed: 3, bend: 150 })).toEqual(renderStroke({ stroke: 'ka', hz: 100, sampleRate: SR, seed: 3 }));
    expect(renderStroke({ stroke: 'na', hz: 277, sampleRate: SR, seed: 3, bend: 150 })).toEqual(renderStroke({ stroke: 'na', hz: 277, sampleRate: SR, seed: 3 }));
  });

  it('lets a ringing Na shimmer: its harmonics beat instead of fading smoothly', () => {
    const na = renderStroke({ stroke: 'na', hz: 277, sampleRate: HI, seed: 9 });
    const env = Array.from({ length: 12 }, (_, i) => level(na, 554, 0.05 + i * 0.06));
    // A smooth decay never rises; split modes make the level dip and come back.
    const rises = env.slice(1).filter((v, i) => v > env[i]! * 1.05).length;
    expect(rises).toBeGreaterThan(0);
  });

  it('keeps the rim stroke bright but trims the top of a high-tuned dayan', () => {
    const top = (hz: number) => {
      const x = renderStroke({ stroke: 'na', hz, sampleRate: HI, seed: 9 });
      return level(x, hz * 5, 0.02) / level(x, hz * 2, 0.02);
    };
    expect(top(450)).toBeLessThan(top(277));
    expect(top(180)).toBeGreaterThan(top(277) * 0.9);
    expect(contactSpectrum(0, 0.001)).toBe(1);
    expect(contactSpectrum(2000, 0.001)).toBeCloseTo(0, 9); // first zero at 2/T
  });

  it('darkens softer strokes', () => {
    expect(toneCutoffHz(1)).toBeGreaterThan(18000);
    expect(toneCutoffHz(0.5)).toBeLessThan(toneCutoffHz(0.8));
    expect(toneCutoffHz(0.2)).toBeGreaterThan(1800);
  });

  it('plays each stroke through a low-pass set by its level', async () => {
    // Teentaal at 120 with no variation: sam is accented, the khali's Ta is not. At 48 kHz the
    // cutoffs aren't capped by the sample rate, so different levels must give different cutoffs.
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 }, undefined, undefined, 48_000);
    inst.start(0);
    run(4.6);
    const levels = new Set<number>();
    const cutoffs = new Set<number>();
    for (const src of ctx.sources) {
      const tone = src.connections[0] as FakeBiquad;
      const level = voiceGain(src).gain.events[0]!.value;
      levels.add(Number(level.toFixed(3)));
      expect(tone.type).toBe('lowpass');
      expect(tone.frequency.value).toBeCloseTo(Math.min(toneCutoffHz(level), ctx.sampleRate * 0.45), 6);
      cutoffs.add(Math.round(tone.frequency.value));
    }
    expect(levels.size).toBeGreaterThan(1); // more than one level was checked
    expect(cutoffs.size).toBeGreaterThan(1); // and each got its own cutoff
  });

  it('plays the same exact sample every time when natural variation is off', async () => {
    const { ctx, inst, run } = await setup({ tempo: 240, variation: 0, bayanGlide: 60 }, thekaById('t60')!.parsed);
    inst.start(0);
    run(4);
    const ge = ctx.sources.filter((s) => busOf(s) === busOf(ctx.sources[1]!) && s.buffer!.duration > 1);
    expect(ge.length).toBeGreaterThan(2);
    expect(new Set(ge.map((s) => s.buffer)).size).toBe(1);
  });
});

async function setup(config: Partial<TablaConfig> = {}, theka = thekaById('t00')!.parsed, renderer: StrokeRenderer = inlineStrokeRenderer(), sampleRate = SR) {
  const ctx = new FakeAudioContext({ sampleRate });
  ctx.state = 'running';
  const ticker = new ManualTicker();
  let clock: LookaheadClock | null = null;
  const inst = new TablaInstrument(renderer, (c) => (clock = new LookaheadClock(() => c.currentTime, ticker, { lookahead: 0.2 })));
  inst.setPitch(277, 104);
  inst.setTheka(theka);
  inst.setConfig({ ...DEFAULT_TABLA, ...config });
  const out = ctx.createGain();
  await inst.attach(ctx as unknown as AudioContext, out as unknown as AudioNode);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.025) {
      ctx.advance(0.025);
      ticker.fire();
    }
  };
  return { ctx, inst, run, ticker, out, clock: () => clock! };
}

/** Which drum a source plays through: its gain goes to the dayan or bayan bus. */
function busOf(src: FakeBufferSource): unknown {
  return voiceGain(src).connections[0];
}

/** A stroke's own gain: source → tone filter → gain. */
function voiceGain(src: FakeBufferSource): FakeGain {
  return (src.connections[0] as FakeBiquad).connections[0] as FakeGain;
}

describe('TablaInstrument', () => {
  it('prepares every stroke before it plays', async () => {
    const { inst } = await setup();
    expect(inst.ready).toBe(true);
  });

  it('plays the theka in time, with both drums on Dha', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 });
    inst.start(0.1);
    run(2.05);
    const starts = ctx.sources.map((s) => s.startedAt!);
    // Matras at 0.1, 0.6, 1.1, 1.6, 2.1 (Dha Dhin Dhin Dha Dha): two strokes each.
    expect(starts.slice(0, 10)).toEqual([0.1, 0.1, 0.6, 0.6, 1.1, 1.1, 1.6, 1.6, 2.1, 2.1]);
    const buses = new Set(ctx.sources.slice(0, 2).map(busOf));
    expect(buses.size).toBe(2); // dayan and bayan
    expect(inst.recentBeats()[0]).toMatchObject({ time: 0.1, matra: 0, marker: 'X' });
  });

  it('humanizes slightly when variation is on, never early', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 100 });
    inst.start(0.1);
    run(4);
    const beats = inst.recentBeats();
    for (const s of ctx.sources) {
      const nearest = beats.reduce((best, b) => (Math.abs(b.time - s.startedAt!) < Math.abs(best - s.startedAt!) ? b.time : best), Infinity);
      expect(s.startedAt! - nearest).toBeGreaterThanOrEqual(0);
      expect(s.startedAt! - nearest).toBeLessThanOrEqual(0.0061);
    }
    expect(new Set(ctx.sources.map((s) => s.playbackRate.value)).size).toBeGreaterThan(2);
  });

  it('changes tempo while playing without a restart or a gap', async () => {
    const { ctx, inst, run } = await setup({ tempo: 60, variation: 0 });
    inst.start(0);
    run(1.5);
    inst.setConfig({ ...DEFAULT_TABLA, tempo: 240, variation: 0 });
    run(2);
    const times = inst.recentBeats().map((b) => b.time);
    const matras = inst.recentBeats().map((b) => b.matra);
    expect(matras.slice(0, 6)).toEqual([0, 1, 2, 3, 4, 5]); // carries on counting
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(gaps[0]).toBeCloseTo(1, 6);
    // Once the new tempo applies, matras are 0.25 s apart; no gap is longer than the old one.
    expect(gaps[gaps.length - 1]).toBeCloseTo(0.25, 6);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1 + 1e-9);
    expect(ctx.sources.length).toBeGreaterThan(8);
  });

  it('damps a ringing stroke when the same drum is struck again', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 }, parseTheka('Tin Te', ['X']));
    inst.start(0);
    run(0.4); // schedules Te at 0.5
    const tin = ctx.sources[0]!;
    expect(tin.stoppedAt).not.toBeNull();
    expect(tin.stoppedAt!).toBeLessThan(0.6);
  });

  it('sets dayan and bayan levels independently', async () => {
    const { ctx, inst, run } = await setup({ dayan: 100, bayan: 0, variation: 0 });
    inst.start(0);
    run(0.1);
    // The first matra is Dha: the dayan stroke, then the bayan stroke.
    const [dayan, bayan] = ctx.sources.map((s) => busOf(s) as FakeGain);
    expect(dayan!.gain.value).toBe(1);
    expect(bayan!.gain.value).toBe(0);
    inst.setConfig({ ...DEFAULT_TABLA, dayan: 50, bayan: 100 });
    expect(dayan!.gain.value).toBeCloseTo(0.25, 9); // audio taper: (50/100)^2
    expect(bayan!.gain.value).toBe(1);
  });

  it('retunes to a new pitch at once and re-renders in the background', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 });
    inst.start(0);
    run(0.1);
    inst.setPitch(277 * 2 ** (2 / 12), 104);
    run(0.6);
    const dayanBus = busOf(ctx.sources[0]!);
    const dayan = ctx.sources.filter((s) => busOf(s) === dayanBus);
    // The stroke that was ringing glides to the new pitch; later strokes start on it.
    expect(dayan[0]!.playbackRate.events.some((e) => e.type === 'target')).toBe(true);
    for (const s of dayan) expect(s.playbackRate.value).toBeCloseTo(2 ** (2 / 12), 9);
    expect(dayan.length).toBeGreaterThan(1);
  });

  it('counts in with light dayan strokes, then starts the theka at sam', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0, countIn: 4 }, four);
    inst.start(1);
    run(3.6);
    const starts = ctx.sources.map((s) => s.startedAt!).sort((a, b) => a - b);
    // Four count-in strokes half a second apart, then Dha (both drums) at sam, 1 + 4 × 0.5 = 3 s.
    expect(starts.slice(0, 4)).toEqual([1, 1.5, 2, 2.5]);
    expect(starts.filter((t) => Math.abs(t - 3) < 1e-9)).toHaveLength(2);
    expect(inst.countInUntil).toBe(3);
    expect(inst.recentBeats()[0]!.time).toBe(3);
  });

  it('cancels a count-in still to come when stopped', async () => {
    const { ctx, inst, run } = await setup({ tempo: 60, variation: 0, countIn: 8 });
    inst.start(0.5);
    run(1);
    inst.stop(ctx.currentTime);
    const later = ctx.sources.filter((s) => s.startedAt! > ctx.currentTime);
    expect(later.length).toBeGreaterThan(0);
    for (const s of later) expect(s.stoppedAt).not.toBeNull();
    expect(inst.countInUntil).toBe(0);
  });

  it('ramps the tempo at sam and tells listeners as each step is heard', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const { ctx, inst, run } = await setup({ tempo: 60, variation: 0, ramp: { on: true, step: 30, every: 1, target: 120 } }, four);
    vi.useFakeTimers();
    try {
      const heard: [number, number][] = [];
      inst.onTempoChange((t) => heard.push([t, ctx.currentTime]));
      inst.start(0);
      for (let i = 0; i < 400; i++) {
        run(0.025);
        await vi.advanceTimersByTimeAsync(25);
      }
      expect(heard.map((h) => h[0])).toEqual([90, 120]);
      // Announced when the sam sounds (cycle 1 at 4 s, cycle 2 at 4 + 8/3 s), not before.
      expect(heard[0]![1]).toBeGreaterThanOrEqual(4 - 0.03);
      expect(heard[0]![1]).toBeLessThan(4.1);
      expect(inst.tempo).toBe(120);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports the theka and tempo it plays when they are heard, and not a switch cut off by stop', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const other = parseTheka('Na | Tin | Tin | Na', ['X', '2', '0', '3']);
    const { ctx, inst, run } = await setup({ tempo: 60, variation: 0 }, four);
    vi.useFakeTimers();
    try {
      const heard: { theka: unknown; tempo: number; at: number }[] = [];
      inst.onHeard((h) => heard.push({ ...h, at: ctx.currentTime }));
      inst.start(0);
      const step = async (seconds: number) => {
        for (let t = 0; t < seconds; t += 0.025) {
          run(0.025);
          await vi.advanceTimersByTimeAsync(25);
        }
      };
      await step(2);
      expect(heard).toEqual([{ theka: four, tempo: 60, at: expect.any(Number) }]);
      inst.setTheka(other);
      await step(3);
      expect(heard.map((h) => h.theka)).toEqual([four, other]);
      // Reported when its first matra sounds, not when it was chosen or queued.
      const first = inst.recentBeats().find((b) => b.theka === other)!;
      expect(heard[1]!.at).toBeGreaterThanOrEqual(first.time - 0.03);
      expect(heard[1]!.at).toBeLessThan(first.time + 0.1);

      // A switch the lookahead has queued, but a stop cuts off before it sounds, is never reported.
      inst.setTheka(four);
      const queued = () => inst.recentBeats().some((b) => b.theka === four && b.time > ctx.currentTime);
      for (let i = 0; i < 80 && !queued(); i++) await step(0.025);
      expect(queued()).toBe(true); // in the lookahead, not yet heard
      inst.stop(ctx.currentTime);
      await vi.advanceTimersByTimeAsync(2000);
      expect(heard.map((h) => h.theka)).toEqual([four, other]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports at the stop a beat that sounded but whose report had not run yet', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const { ctx, inst, run } = await setup({ tempo: 60, variation: 0 }, four);
    vi.useFakeTimers();
    try {
      const heard: unknown[] = [];
      inst.onHeard((h) => heard.push(h.theka));
      inst.start(0);
      run(1); // the first beat has sounded; the timers (a busy main thread) haven't run
      expect(heard).toEqual([]);
      inst.stop(ctx.currentTime);
      expect(heard).toEqual([four]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(heard).toEqual([four]); // once
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a queued ramp step when the player changes the tempo before it is heard', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const ramp = { on: true, step: 20, every: 1, target: 120 };
    const { inst, run } = await setup({ tempo: 60, variation: 0, ramp }, four);
    vi.useFakeTimers();
    try {
      const heard: number[] = [];
      inst.onTempoChange((t) => heard.push(t));
      inst.start(0);
      // Just before sam at 4 s: the lookahead has queued sam at 80, not yet announced.
      run(3.9);
      expect(inst.tempo).toBe(80);
      // The player turns the ramp off and picks 70.
      inst.setConfig({ ...DEFAULT_TABLA, tempo: 70, variation: 0, ramp: { ...ramp, on: false } });
      await vi.advanceTimersByTimeAsync(1000);
      expect(heard).toEqual([]); // the step to 80 never reaches the settings
      expect(inst.tempo).toBe(70);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applies a tempo the player chooses even when the settings already show it', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const ramp = { on: true, step: 20, every: 1, target: 120 };
    const { inst, run } = await setup({ tempo: 60, variation: 0, ramp }, four);
    vi.useFakeTimers();
    try {
      const heard: number[] = [];
      inst.onTempoChange((t) => heard.push(t));
      inst.start(0);
      run(3.9);
      expect(inst.tempo).toBe(80); // queued, while 60 is still shown
      // The player picks 60, which the settings already hold: setConfig alone would see no change.
      inst.chooseTempo(60);
      await vi.advanceTimersByTimeAsync(1000);
      expect(heard).toEqual([]);
      expect(inst.tempo).toBe(60);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores its own ramp step coming back through the settings, even late', async () => {
    const four = parseTheka('Dha | Dhin | Dhin | Dha', ['X', '2', '0', '3']);
    const ramp = { on: true, step: 30, every: 1, target: 150 };
    const { inst, run } = await setup({ tempo: 60, variation: 0, ramp }, four);
    vi.useFakeTimers();
    try {
      let config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ramp };
      const after: number[] = [];
      inst.onTempoChange((tempo) => {
        config = { ...config, tempo };
        inst.setConfig(config);
        after.push(inst.tempo);
      });
      inst.start(0);
      // Run the audio far ahead of the timers (a hidden page's long lookahead): the sequencer
      // reaches 150 before the step to 90 is announced. The echo of 90 must not pull it back.
      run(9);
      expect(inst.tempo).toBe(150);
      await vi.advanceTimersByTimeAsync(20_000);
      // Each step (90, 120, 150) came back through the settings after the sequencer reached
      // 150, and none of them pulled it back.
      expect(after).toEqual([150, 150, 150]);
      expect(inst.tempo).toBe(150);
      expect(config.tempo).toBe(150);
      // A tempo the player picks afterwards still applies.
      inst.setConfig({ ...config, tempo: 90 });
      expect(inst.tempo).toBe(90);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-renders only the Ge when the bayan glide changes, and asks for the right bend', async () => {
    const asked: StrokeRenderParams[] = [];
    const inline = inlineStrokeRenderer();
    const renderer: StrokeRenderer = {
      render: (jobs) => {
        asked.push(...jobs);
        return inline.render(jobs);
      },
      dispose: () => inline.dispose(),
    };
    const { inst } = await setup({ bayanGlide: 0 }, undefined, renderer);
    expect(asked.filter((j) => j.stroke === 'ge').every((j) => j.bend === 0)).toBe(true);
    asked.length = 0;
    vi.useFakeTimers();
    try {
      inst.setConfig({ ...DEFAULT_TABLA, bayanGlide: 50 });
      await vi.advanceTimersByTimeAsync(400);
      expect(asked.map((j) => j.stroke)).toEqual(Array(STROKE_VARIANTS).fill('ge'));
      // Variant 0 glides exactly as set; the others spread around it.
      expect(asked.map((j) => j.bend)).toEqual(GE_BEND_SPREAD.map((k) => bayanBendCents(50) * k));
      expect(asked[0]!.bend).toBe(100);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops scheduling on stop and lets the drums ring out briefly', async () => {
    const { ctx, inst, run, ticker } = await setup({ tempo: 120 });
    inst.start(0);
    run(1);
    inst.stop(ctx.currentTime);
    expect(inst.playing).toBe(false);
    expect(ticker.running).toBe(false);
    const count = ctx.sources.length;
    run(2);
    expect(ctx.sources.length).toBe(count);
    expect(inst.recentBeats().every((b) => b.time < ctx.currentTime)).toBe(true);
  });

  it('keeps the stop fade of a ringing stroke inside its remaining lifetime', async () => {
    // Tin at 0 rings; Te queued for 0.25 has already set Tin's quick damping and earlier stop.
    const { ctx, inst, run } = await setup({ tempo: 240, variation: 0 }, parseTheka('Tin Te', ['X']));
    inst.start(0);
    run(0.15);
    const tin = ctx.sources[0]!;
    const deadline = tin.stoppedAt!;
    expect(deadline).toBeLessThan(1);
    const stopAt = ctx.currentTime;
    inst.stop(stopAt);
    const fade = voiceGain(tin).gain.events.filter((e) => e.type === 'target').at(-1)!;
    expect(fade.time).toBeCloseTo(stopAt, 9);
    expect(stopAt + fade.extra! * 8).toBeLessThanOrEqual(tin.stoppedAt! + 1e-9);
    expect(tin.stoppedAt!).toBeLessThanOrEqual(deadline + 1e-9);
  });

  it('cancels strokes that were queued for after the stop', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 });
    inst.start(0);
    run(0.4); // the lookahead has queued the strokes due at 0.5 s
    const queued = ctx.sources.filter((s) => s.startedAt! > ctx.currentTime);
    expect(queued.length).toBeGreaterThan(0);
    inst.stop(ctx.currentTime);
    for (const s of queued) {
      expect(s.stoppedAt).not.toBeNull();
      expect(s.stoppedAt!).toBeLessThanOrEqual(s.startedAt!);
    }
  });

  it('retunes every stroke still ringing, including closed strokes over an open one', async () => {
    // Na rings; the Ka on the bayan doesn't touch the dayan; Tun keeps ringing beneath them.
    const { ctx, inst, run } = await setup({ tempo: 240, variation: 0 }, parseTheka('Tun Na Ge Ge', ['X']));
    inst.start(0);
    run(0.3);
    const live = ctx.sources.filter((s) => s.startedAt! <= ctx.currentTime && (s.stoppedAt === null || s.stoppedAt > ctx.currentTime));
    expect(live.length).toBeGreaterThan(1);
    const before = live.map((s) => s.playbackRate.value);
    inst.setPitch(277 * 2 ** (1 / 12), 104 * 2 ** (1 / 12));
    live.forEach((s, i) => {
      expect(s.playbackRate.events.some((e) => e.type === 'target')).toBe(true);
      expect(s.playbackRate.value / before[i]!).toBeCloseTo(2 ** (1 / 12), 6);
    });
  });

  it('keeps every stroke playable after many bayan tunings (the cache never drops a needed one)', async () => {
    const { inst } = await setup();
    const internals = inst as unknown as { renderBank(): Promise<void>; bank: Map<StrokeKind, unknown[]> };
    for (const semitones of [1, 2, 3, 4, 5, 6, 7, -1]) {
      inst.setPitch(277, 104 * 2 ** (semitones / 12));
      await internals.renderBank();
    }
    for (const stroke of [...DAYAN_STROKES, ...BAYAN_STROKES]) {
      expect(internals.bank.get(stroke), stroke).toHaveLength(STROKE_VARIANTS);
    }
    inst.dispose();
  });

  it('still stops a stroke whose retuning made it ring longer, and keeps retuning it', async () => {
    const { ctx, inst, run } = await setup({ tempo: 10, variation: 0 }, parseTheka('Ge', ['X']));
    inst.start(0);
    run(0.1);
    const ge = ctx.sources[0]!;
    const length = ge.buffer!.duration / ge.playbackRate.value;
    // Seven semitones down plays the buffer about 1.5 times as long.
    inst.setPitch(277, 104 * 2 ** (-7 / 12));
    run(length * 1.15 - 0.1);
    expect(ge.stoppedAt).toBeNull();
    inst.setPitch(277, 104 * 2 ** (-6 / 12));
    expect(ge.playbackRate.value).toBeCloseTo(2 ** (-6 / 12), 6);
    const stopAt = ctx.currentTime;
    inst.stop(stopAt);
    const fade = voiceGain(ge).gain.events.filter((e) => e.type === 'target').at(-1);
    // The stop fades it (it would have been skipped as already over), within its new length.
    expect(fade?.time).toBeCloseTo(stopAt, 9);
    expect(fade!.extra!).toBeGreaterThan(0);
  });

  it('still stops a stroke just after its end as an instant rate change would have it (the rate glides)', async () => {
    const { ctx, inst, run } = await setup({ tempo: 10, variation: 0 }, parseTheka('Ge', ['X']));
    inst.start(0);
    run(0.1);
    const ge = ctx.sources[0]!;
    const r0 = ge.playbackRate.value;
    const retuneAt = ctx.currentTime;
    inst.setPitch(277, 104 * 2 ** (7 / 12));
    const r1 = ge.playbackRate.value;
    // Where the buffer would run out had the rate jumped at once; with the 30 ms glide it runs
    // out about (r1 - r0) * 0.03 / r1 seconds later, so a stop just after this must still fade it.
    const instantEnd = retuneAt + (ge.buffer!.duration - retuneAt * r0) / r1;
    run(instantEnd + 0.004 - ctx.currentTime);
    const stopAt = ctx.currentTime;
    expect(stopAt).toBeGreaterThan(instantEnd);
    inst.stop(stopAt);
    const fade = voiceGain(ge).gain.events.filter((e) => e.type === 'target').at(-1);
    expect(fade?.time).toBeCloseTo(stopAt, 9);
  });

  it('reaches a ringing stroke after it is retuned up and then down near its end', async () => {
    const { ctx, inst, run } = await setup({ tempo: 10, variation: 0 }, parseTheka('Ge', ['X']));
    inst.start(0);
    run(0.1);
    const ge = ctx.sources[0]!;
    const r0 = ge.playbackRate.value;
    inst.setPitch(277, 104 * 2 ** (7 / 12));
    const r1 = ge.playbackRate.value;
    // Just before an instant +7 change would have run the buffer out, retune down 7 semitones.
    const instantEnd = 0.1 + (ge.buffer!.duration - 0.1 * r0) / r1;
    run(instantEnd - 0.005 - ctx.currentTime);
    inst.setPitch(277, 104 * 2 ** (-7 / 12));
    expect(ge.playbackRate.value).toBeCloseTo(r0 * 2 ** (-7 / 12), 6);
    run(0.02);
    const stopAt = ctx.currentTime;
    inst.stop(stopAt);
    const fade = voiceGain(ge).gain.events.filter((e) => e.type === 'target').at(-1);
    expect(fade?.time).toBeCloseTo(stopAt, 9);
  });

  it('can play after attach even if the pitch changed during the first render', async () => {
    let calls = 0;
    const inline = inlineStrokeRenderer();
    const holder: { inst?: TablaInstrument } = {};
    const slow: StrokeRenderer = {
      async render(params) {
        calls++;
        if (calls === 1) {
          // The pitch changes while the first render runs, and the re-render outlasts it.
          holder.inst!.setPitch(290, 108);
          await new Promise((r) => setTimeout(r, 300));
        } else {
          await new Promise((r) => setTimeout(r, 400));
        }
        return inline.render(params);
      },
      dispose() {},
    };
    const ctx = new FakeAudioContext({ sampleRate: SR });
    ctx.state = 'running';
    const inst = new TablaInstrument(slow, (c) => new LookaheadClock(() => c.currentTime, new ManualTicker(), { lookahead: 0.2 }));
    holder.inst = inst;
    inst.setPitch(277, 104);
    inst.setTheka(thekaById('t00')!.parsed);
    inst.setConfig({ ...DEFAULT_TABLA });
    await inst.attach(ctx as unknown as AudioContext, ctx.createGain() as unknown as AudioNode);
    expect(inst.ready).toBe(true);
  });
});

describe('mridangam', () => {
  /** A renderer that records which strokes it was asked for. */
  function recording() {
    const inner = inlineStrokeRenderer();
    const asked: string[] = [];
    const renderer: StrokeRenderer = {
      render: (items) => {
        asked.push(...items.map((i) => i.stroke));
        return inner.render(items);
      },
      dispose: () => inner.dispose(),
    };
    return { renderer, asked };
  }

  it('renders the strokes of both drums, and plays a Carnatic tala on the mridangam', async () => {
    const { renderer, asked } = recording();
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 }, thekaById('c01')!.parsed, renderer);
    expect(new Set(asked)).toEqual(new Set(['na', 'tin', 'tun', 'te', 'ra', 'ge', 'ka', 'nam', 'din', 'chapu', 'ki', 'thom', 'tha']));
    inst.start(0);
    run(2.1);
    // Adi: Tha Dhi Thom Nam on matras 0–3, one stroke each.
    expect(ctx.sources.slice(0, 4).map((s) => s.startedAt)).toEqual([0, 0.5, 1, 1.5]);
    const buses = ctx.sources.slice(0, 4).map(busOf);
    expect(buses[2]).not.toBe(buses[0]); // Thom on the left head
    expect(buses[1]).toBe(buses[0]);
  });

  /** Every beat of the given tradition sounded: a source started at its time. */
  function allSounded(ctx: FakeAudioContext, inst: TablaInstrument, tradition: string): number {
    const beats = inst.recentBeats().filter((b) => b.theka.tradition === tradition && b.bols[0] !== 'S');
    for (const b of beats) expect(ctx.sources.some((src) => Math.abs(src.startedAt! - b.time) < 1e-9)).toBe(true);
    return beats.length;
  }

  it('switches between the tabla and the mridangam while playing, with no silent beats', async () => {
    const { renderer, asked } = recording();
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 }, thekaById('t60')!.parsed, renderer);
    inst.start(0);
    run(1);
    const rendered = asked.length;
    inst.setTheka(thekaById('c01')!.parsed);
    // Nothing more to render: the switch happens at the next sam, as for any theka.
    expect(asked).toHaveLength(rendered);
    run(4);
    expect(inst.recentBeats().at(-1)!.theka.tradition).toBe('carnatic');
    expect(allSounded(ctx, inst, 'carnatic')).toBeGreaterThan(2);
    inst.setTheka(thekaById('t60')!.parsed);
    run(4);
    expect(inst.recentBeats().at(-1)!.theka.tradition).toBe('hindustani');
    expect(allSounded(ctx, inst, 'hindustani')).toBeGreaterThan(2);
  });

  it('plays a Carnatic tala from its first beat when chosen while stopped', async () => {
    // Hindustani, Carnatic and back while stopped, then start on a tala: the bank never lost a
    // drum, so every beat sounds from the first.
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0 }, thekaById('t60')!.parsed);
    inst.start(0);
    run(1);
    inst.stop(ctx.currentTime);
    inst.setTheka(thekaById('c01')!.parsed);
    inst.setTheka(thekaById('t60')!.parsed);
    inst.setTheka(thekaById('c04')!.parsed);
    const from = ctx.sources.length;
    const when = ctx.currentTime + 0.1;
    inst.start(when);
    run(2);
    expect(ctx.sources[from]!.startedAt).toBeCloseTo(when, 9);
    expect(allSounded(ctx, inst, 'carnatic')).toBeGreaterThan(2);
  });

  it('counts in on the mridangam for a Carnatic tala, on the tabla otherwise', async () => {
    for (const [id, stroke] of [['c01', 'ki'], ['t60', 'te']] as const) {
      const { renderer, asked } = recording();
      const { ctx, inst } = await setup({ tempo: 60, variation: 0, countIn: 2 }, thekaById(id)!.parsed, renderer);
      void asked;
      inst.start(0);
      // The two count-in clicks are the first sources, a second apart, from the closed stroke.
      const clicks = ctx.sources.slice(0, 2);
      expect(clicks.map((s) => s.startedAt)).toEqual([0, 1]);
      const bank = (inst as unknown as { bank: Map<string, { buffer: unknown }[]> }).bank;
      expect(bank.get(stroke)!.map((x) => x.buffer)).toContain(clicks[0]!.buffer);
    }
  });
});

describe('lehra', () => {
  const lehra = (id: string, volume = 60) => ({ lehra: { id, volume } });

  it('plays the melody in time with the matras, at the tuned swaras', async () => {
    // Bhupali · 8 on an 8-matra theka: S R G P | D P G R, one note a matra.
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0, ...lehra('l8-bhupali') }, thekaById('t60')!.parsed);
    inst.setLehraTuning(220, 'equal');
    inst.start(0.1);
    run(1.2);
    // Each note: two reeds and a sub-octave, all started together.
    const notes = ctx.oscillators.filter((o) => o.type === 'square');
    expect(notes.slice(0, 3).map((o) => o.startedAt)).toEqual([0.1, 0.6, 1.1]);
    // Sa, Re, Ga in equal temperament from Sa = 220 Hz; the square sounds an octave down.
    expect(notes.slice(0, 3).map((o) => o.frequency.value * 2)).toEqual([220, 220 * 2 ** (2 / 12), 220 * 2 ** (4 / 12)].map((f) => expect.closeTo(f, 6)));
  });

  it('uses just intervals when the tuning asks for them', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0, ...lehra('l8-bhupali') }, thekaById('t60')!.parsed);
    inst.setLehraTuning(220, 'just');
    inst.start(0);
    run(1.1);
    const ga = ctx.oscillators.filter((o) => o.type === 'square')[2]!;
    expect(ga.frequency.value * 2).toBeCloseTo(220 * 1.25, 6);
  });

  it('splits a matra between its notes', async () => {
    // Yaman · 8 matra 2 is "N.,R": two half-matra notes.
    const { ctx, inst, run } = await setup({ tempo: 60, variation: 0, ...lehra('l8-yaman') }, thekaById('t60')!.parsed);
    inst.start(0);
    run(1.3);
    expect(ctx.oscillators.filter((o) => o.type === 'square').map((o) => o.startedAt)).toEqual([0, 1, 1.5]);
  });

  it('waits through the count-in and starts at sam with the theka', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0, countIn: 4, ...lehra('l8-bhupali') }, thekaById('t60')!.parsed);
    inst.start(1);
    run(4.2);
    // Four count-in strokes from 1 s, half a second apart: sam is at 3 s, and the melody with it.
    expect(inst.countInUntil).toBe(3);
    expect(ctx.oscillators.filter((o) => o.type === 'square').slice(0, 3).map((o) => o.startedAt)).toEqual([3, 3.5, 4]);
    expect(ctx.oscillators.every((o) => o.startedAt! >= 3)).toBe(true);
  });

  it('follows a tempo ramp, splitting each matra at the new tempo', async () => {
    // One cycle (8 matras) at 60, then 120 from the second sam at 8 s. Yaman · 8 splits matra 2
    // into two half-matra notes: 1 and 1.5 s in the first cycle, 8.5 and 8.75 s in the second.
    const { ctx, inst, run } = await setup(
      { tempo: 60, variation: 0, ramp: { on: true, step: 60, every: 1, target: 120 }, ...lehra('l8-yaman') },
      thekaById('t60')!.parsed,
    );
    inst.start(0);
    run(9.2);
    const starts = ctx.oscillators.filter((o) => o.type === 'square').map((o) => o.startedAt!);
    expect(starts.slice(0, 3)).toEqual([0, 1, 1.5]);
    expect(starts.filter((t) => t >= 8).slice(0, 4)).toEqual([8, 8.5, 8.75, 9]);
  });

  it('moves the later part of a split matra with a tempo change made during the matra', async () => {
    // Yaman · 8 at 60: matra 2 ("N.,R") starts at 1 s, its second half due at 1.5 s.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(1.05);
    // To 120 at 1.05 s, beat position 1.05: position 1.5 (the second half) is 0.45 beats on, at
    // 1.275 s, and the next matra (position 2) at 1.525 s, as the strokes are.
    inst.setConfig({ ...config, tempo: 120 });
    run(0.6);
    const starts = ctx.oscillators.filter((o) => o.type === 'square').map((o) => o.startedAt!);
    expect(starts.slice(0, 4)).toEqual([0, 1, expect.closeTo(1.275, 9), expect.closeTo(1.525, 9)]);
  });

  it('starts a split note with the stroke at the same beat position after a big tempo change', async () => {
    // Yaman · 8 on Keherwa 2 at 60: matra 2 is "N.,R" against "NaTi", both halves due at 1.5 s.
    // Down to 10 at about 1.25 s, before either is scheduled: both move to the same new time,
    // well over a second later.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run } = await setup(config, thekaById('t61')!.parsed);
    inst.start(0);
    run(1.25);
    const t = ctx.currentTime;
    const strokesBefore = ctx.sources.length;
    inst.setConfig({ ...config, tempo: 10 });
    run(2);
    const expected = t + (1.5 - t) * 6;
    const re = ctx.oscillators.filter((o) => o.type === 'square')[2]!;
    expect(re.startedAt!).toBeCloseTo(expected, 9);
    const ti = Math.min(...ctx.sources.slice(strokesBefore).map((s) => s.startedAt!));
    expect(ti).toBeCloseTo(expected, 9);
  });

  it('ends a held note with its matra after a tempo change during it', async () => {
    // Bhupali · 16 at 60: "S R G -", so Ga is held from 2 s to position 4, at 4 s. To 120 at
    // about 2.5 s: position 4 comes sooner, and the note's release moves with it.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l16-bhupali') };
    const { ctx, inst, run } = await setup(config);
    inst.start(0);
    run(2.5);
    const t = ctx.currentTime;
    const ga = ctx.oscillators.filter((o) => o.type === 'square')[2]!;
    expect(ga.startedAt).toBe(2);
    const before = ga.stoppedAt!;
    inst.setConfig({ ...config, tempo: 120 });
    const sam = t + (4 - t) * 0.5;
    expect(ga.stoppedAt!).toBeCloseTo(before - (4 - sam), 9);
    run(1);
    // The next note, Pa, starts at position 4, where Ga's release now begins.
    const pa = ctx.oscillators.filter((o) => o.type === 'square')[3]!;
    expect(pa.startedAt!).toBeCloseTo(sam, 9);
  });

  it('stops the melody when it is switched off or changed, and plays only the new one', async () => {
    // Bhupali · 8 at 30: a note every 2 s.
    const config = { ...DEFAULT_TABLA, tempo: 30, variation: 0, ...lehra('l8-bhupali') };
    const { ctx, inst, run } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(1);
    const first = ctx.oscillators.filter((o) => o.type === 'square')[0]!;
    inst.setConfig({ ...config, lehra: { id: 'off', volume: 60 } });
    // The sounding note fades out now rather than holding to its end near 2 s.
    expect(first.stoppedAt!).toBeLessThanOrEqual(ctx.currentTime + 0.25 + 1e-9);
    const count = ctx.oscillators.length;
    run(4);
    expect(ctx.oscillators).toHaveLength(count);
    // Another melody: only its notes from the next matra on.
    inst.setConfig({ ...config, lehra: { id: 'l8-yaman', volume: 60 } });
    run(2.1);
    const yaman = ctx.oscillators.slice(count).filter((o) => o.type === 'square');
    expect(yaman.length).toBeGreaterThan(0);
    for (const o of yaman) expect(o.startedAt!).toBeGreaterThan(5);
  });

  it('cuts a held note at a switch to a theka the melody does not fit', async () => {
    // Bhupali · 16 at 60 on Teentaal: "S R G -", so Ga sounds from 2 s to 4 s. Keherwa (8
    // matras) takes over at the next matra, 3 s, in the middle of that Ga.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l16-bhupali') };
    const { ctx, inst, run } = await setup(config);
    inst.start(0);
    run(2.05);
    inst.setTheka(thekaById('t60')!.parsed);
    run(3);
    const notes = ctx.oscillators.filter((o) => o.type === 'square');
    expect(notes.map((o) => o.startedAt)).toEqual([0, 1, 2]);
    expect(notes[2]!.stoppedAt!).toBeLessThanOrEqual(3 + 0.25 + 1e-9);
  });

  it('keeps the end of a note already inside the scheduled window', async () => {
    // Yaman · 8 on Keherwa 1 (one bol a matra) at 60: matra 2 is "N.,R", so Ni ends and Re
    // starts at 1.5 s, where no stroke falls. Once the window reaches 1.5 s, Re is queued to start
    // then; slowing down must not stretch Ni over it (nor clip Ni if speeding up).
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(1.4);
    const [ni, re] = ctx.oscillators.filter((o) => o.type === 'square').slice(1, 3);
    expect(re!.startedAt).toBe(1.5);
    const before = ni!.stoppedAt!;
    inst.setConfig({ ...config, tempo: 10 });
    expect(ni!.stoppedAt).toBe(before);
    expect(re!.startedAt).toBe(1.5);
  });

  it('cuts a held note at a switch to another theka of the same length, and starts again at its sam', async () => {
    // As above, switching to another 16-matra theka with a ramp step at its sam: the melody
    // starts again from Sa at the switch (3 s), and Ga does not hold over it.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ramp: { on: true, step: 60, every: 1, target: 120 }, ...lehra('l16-bhupali') };
    const { ctx, inst, run } = await setup(config);
    inst.start(0);
    run(2.05);
    inst.setTheka(thekaById('t01')!.parsed);
    run(1.2);
    const notes = ctx.oscillators.filter((o) => o.type === 'square');
    expect(notes.map((o) => o.startedAt)).toEqual([0, 1, 2, 3]);
    expect(notes[2]!.stoppedAt!).toBeLessThanOrEqual(3 + 0.25 + 1e-9);
    expect(notes[3]!.frequency.value).toBeCloseTo(notes[0]!.frequency.value, 9);
  });

  it('keeps a queued note before the next one after a sharp speed-up', async () => {
    // Yaman · 8 on Keherwa 1 at 60: Re (second half of "N.,R") is queued at 1.5 s by 1.4 s,
    // where no stroke falls. Up to 600 then: the change takes effect from Re's start, so Ga
    // (position 2) follows it, half a matra at 600 later, rather than starting before it.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(1.4);
    inst.setConfig({ ...config, tempo: 600 });
    run(0.3);
    const [re, ga] = ctx.oscillators.filter((o) => o.type === 'square').slice(2, 4);
    expect(re!.startedAt).toBe(1.5);
    expect(ga!.startedAt!).toBeCloseTo(1.55, 9);
  });

  it('lets a tempo change take effect at once after the melody is switched off', async () => {
    // As above, but the melody is switched off at 1.4 s, so Re never starts and the change to
    // 600 needn't wait for it: the next stroke (position 2) comes 0.06 s after the change.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(1.4);
    const off = { ...config, lehra: { id: 'off', volume: 60 } };
    inst.setConfig(off);
    const t = ctx.currentTime;
    const before = ctx.sources.length;
    inst.setConfig({ ...off, tempo: 600 });
    run(0.2);
    const next = Math.min(...ctx.sources.slice(before).map((s) => s.startedAt!));
    expect(next).toBeCloseTo(t + (2 - t) * 0.1, 9);
  });

  it('does not rewind the beat when the melody is switched off after a change that waited for it', async () => {
    // As above: at 1.4 s, 600 is set to start after Re (1.5 s). Then the melody is switched off
    // (Re never starts) and the tempo set back to 60, all before the next pass: the next stroke
    // stays at 2 s.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(1.4);
    const before = ctx.sources.length;
    inst.setConfig({ ...config, tempo: 600 });
    const off = { ...config, tempo: 600, lehra: { id: 'off', volume: 60 } };
    inst.setConfig(off);
    inst.setConfig({ ...off, tempo: 60 });
    run(0.7);
    const next = Math.min(...ctx.sources.slice(before).map((s) => s.startedAt!));
    expect(next).toBeCloseTo(2, 9);
  });

  it('keeps an end the hidden-page window already reached, after the page is shown again', async () => {
    // Yaman · 8 on Keherwa 1 at 20 (3 s a matra): matra 1 is "N.,R", so Ni ends and Re starts at
    // 4.5 s, where no stroke falls; the next stroke is at 6 s. Hidden at about 3.1 s, the longer
    // window queues Re. Shown again, the window shrinks below 4.5 s; a slowdown then must leave
    // Ni's end, since Re is already queued to start there.
    const config = { ...DEFAULT_TABLA, tempo: 20, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run, clock } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(3.1);
    clock().setHidden(true);
    run(0.1);
    clock().setHidden(false);
    run(0.1);
    const [ni, re] = ctx.oscillators.filter((o) => o.type === 'square').slice(1, 3);
    expect(re!.startedAt).toBe(4.5);
    const before = ni!.stoppedAt;
    inst.setConfig({ ...config, tempo: 10 });
    expect(ni!.stoppedAt).toBe(before);
  });

  it('follows the latest of two tempo changes made between scheduling passes', async () => {
    // Ga held from 2 s to position 4. At about 2.5 s, up to 600 moves position 4 into the window
    // already scheduled; straight back to 60, before the next pass, puts it back at 4 s.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l16-bhupali') };
    const { ctx, inst, run } = await setup(config);
    inst.start(0);
    run(2.5);
    const ga = ctx.oscillators.filter((o) => o.type === 'square')[2]!;
    const before = ga.stoppedAt!;
    inst.setConfig({ ...config, tempo: 600 });
    expect(ga.stoppedAt!).toBeLessThan(before);
    inst.setConfig({ ...config, tempo: 60 });
    expect(ga.stoppedAt!).toBeCloseTo(before, 9);
    run(1.6);
    expect(ctx.oscillators.filter((o) => o.type === 'square')[3]!.startedAt!).toBeCloseTo(4, 9);
  });

  it('keeps that cut when the tempo slows before it', async () => {
    // As above, with the switch scheduled by 2.85 s; then down to 30, which would otherwise
    // stretch Ga's end (position 4) well past the switch at 3 s.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l16-bhupali') };
    const { ctx, inst, run } = await setup(config);
    inst.start(0);
    run(2.05);
    inst.setTheka(thekaById('t60')!.parsed);
    run(0.8);
    const ga = ctx.oscillators.filter((o) => o.type === 'square')[2]!;
    expect(ga.stoppedAt!).toBeLessThanOrEqual(3 + 0.25 + 1e-9);
    inst.setConfig({ ...config, tempo: 30 });
    expect(ga.stoppedAt!).toBeLessThanOrEqual(3 + 0.25 + 1e-9);
  });

  it('still plays the notes due before such a switch when one late timer reaches both', async () => {
    // Yaman · 8 at 60 on Keherwa: the last matra is "G,R", at 7 and 7.5 s. Teentaal is asked
    // for at 7.2 s; then a single late tick (a throttled timer) reaches past both 7.5 and the
    // switch at 8 s.
    const config = { ...DEFAULT_TABLA, tempo: 60, variation: 0, ...lehra('l8-yaman') };
    const { ctx, inst, run, ticker } = await setup(config, thekaById('t60')!.parsed);
    inst.start(0);
    run(7.2);
    inst.setTheka(thekaById('t00')!.parsed);
    ctx.advance(0.7);
    ticker.fire();
    run(2);
    const late = ctx.oscillators.filter((o) => o.type === 'square' && o.startedAt! >= 7);
    // "G" at 7 s, and "R" as soon as the late tick allows; nothing from Teentaal's sam on.
    expect(late).toHaveLength(2);
    expect(late[1]!.startedAt!).toBeGreaterThanOrEqual(7.5);
    expect(late[1]!.startedAt!).toBeLessThan(8);
  });

  it('retunes notes sounding or queued when Sa or the temperament changes', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0, ...lehra('l8-bhupali') }, thekaById('t60')!.parsed);
    inst.setLehraTuning(220, 'equal');
    inst.start(0);
    run(0.35); // Sa sounding, Re queued at 0.5 s
    inst.setLehraTuning(220 * 2 ** (1 / 12), 'just');
    const [sa, re] = ctx.oscillators.filter((o) => o.type === 'square');
    const newSa = 220 * 2 ** (1 / 12);
    // The square sounds an octave below the note; both glide to the new tuning (just Re is 9/8).
    expect(sa!.frequency.value * 2).toBeCloseTo(newSa, 6);
    expect(re!.frequency.value * 2).toBeCloseTo(newSa * 9 / 8, 6);
    expect(sa!.frequency.events.at(-1)!.type).toBe('target');
  });

  it('stays silent when the lehra does not fit the cycle, or is off', async () => {
    const wrong = await setup({ tempo: 120, ...lehra('l8-yaman') }); // Teentaal: 16 matras
    expect(wrong.inst.lehra).toBeNull();
    wrong.inst.start(0);
    wrong.run(2);
    expect(wrong.ctx.oscillators).toHaveLength(0);
    const off = await setup({ tempo: 120 });
    off.inst.start(0);
    off.run(2);
    expect(off.ctx.oscillators).toHaveLength(0);
  });

  it('silences queued notes on stop', async () => {
    const { ctx, inst, run } = await setup({ tempo: 120, variation: 0, ...lehra('l8-bhupali') }, thekaById('t60')!.parsed);
    inst.start(0);
    run(0.35); // the note at 0 is sounding, and the lookahead has queued the one at 0.5
    inst.stop(0.35);
    for (const o of ctx.oscillators) expect(o.stoppedAt!).toBeLessThanOrEqual(Math.max(0.35 + 0.25, o.startedAt!));
    const queued = ctx.oscillators.filter((o) => o.startedAt! > 0.35);
    expect(queued.length).toBeGreaterThan(0);
    for (const o of queued) expect(o.stoppedAt).toBe(o.startedAt);
    const count = ctx.oscillators.length;
    run(2);
    expect(ctx.oscillators).toHaveLength(count);
  });
});

describe('tabla and tanpura together', () => {
  it('play independently and simultaneously through the engine', async () => {
    let ctx: FakeAudioContext | null = null;
    const tickers: ManualTicker[] = [];
    const manager = new AudioContextManager(() => {
      ctx = new FakeAudioContext({ sampleRate: SR });
      return ctx as unknown as AudioContext;
    });
    const engine = new AudioEngine(manager);
    // Each instrument has its own clock and timer, as in the app.
    const makeClock = (c: BaseAudioContext) => {
      const ticker = new ManualTicker();
      tickers.push(ticker);
      return new LookaheadClock(() => c.currentTime, ticker, { lookahead: 0.2 });
    };
    const tabla = new TablaInstrument(inlineStrokeRenderer(), makeClock);
    tabla.setTheka(thekaById('t00')!.parsed);
    const tanpura = new TanpuraInstrument(inlineStringRenderer(), makeClock);
    engine.register(tabla);
    engine.register(tanpura);

    expect(await engine.start('tabla')).toBe(true);
    expect(await engine.start('tanpura')).toBe(true);
    expect(tabla.playing && tanpura.playing).toBe(true);

    engine.stop('tabla');
    expect(tabla.playing).toBe(false);
    expect(tanpura.playing).toBe(true);

    const before = ctx!.sources.length;
    for (let i = 0; i < 200; i++) {
      ctx!.advance(0.025);
      for (const t of tickers) t.fire();
    }
    // Only the tanpura keeps adding sounds.
    expect(ctx!.sources.length).toBeGreaterThan(before);
    expect(engine.snapshot().playing).toEqual(new Set(['tanpura']));
  });
});

describe('InlineRenderer', () => {
  it('lets the page run between items, even when each item is quick', async () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    try {
      const renderer = new InlineRenderer<number>(
        (n) => new Float32Array(n),
        // eslint-disable-next-line require-yield
        function* (n) {
          return new Float32Array(n);
        },
      );
      const out = await renderer.render([1, 2, 3]);
      expect(out.map((x) => x.length)).toEqual([1, 2, 3]);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3);
    } finally {
      spy.mockRestore();
    }
  });
});
