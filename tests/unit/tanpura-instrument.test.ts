import { describe, expect, it, vi } from 'vitest';
import { LookaheadClock } from '../../src/audio/scheduling/LookaheadClock';
import { TanpuraInstrument } from '../../src/instruments/tanpura/TanpuraInstrument';
import { runSliced } from '../../src/audio/render/OfflineRenderer';
import { inlineStringRenderer, type StringRenderer } from '../../src/instruments/tanpura/renderer';
import { renderTanpuraString, tanpuraStringSteps } from '../../src/instruments/tanpura/synth';
import { DEFAULT_TANPURA, type TanpuraConfig } from '../../src/music/tanpura/config';
import { midiToHz } from '../../src/music/tuning/pitch';
import { FakeAudioContext, type FakeBufferSource, type FakeGain } from '../fakes/fakeAudioContext';
import { ManualTicker } from '../fakes/manualTicker';

async function setup(config: Partial<TanpuraConfig> = {}, sa = 200, renderer: StringRenderer = inlineStringRenderer()) {
  // A low sample rate keeps the rendering fast in tests.
  const ctx = new FakeAudioContext({ sampleRate: 8000 });
  ctx.state = 'running';
  const ticker = new ManualTicker();
  const inst = new TanpuraInstrument(renderer, (c) => new LookaheadClock(() => c.currentTime, ticker, { lookahead: 0.2 }));
  inst.setPitch(sa);
  inst.setConfig({ ...DEFAULT_TANPURA, ...config });
  const out = ctx.createGain();
  await inst.attach(ctx as unknown as AudioContext, out as unknown as AudioNode);
  /** Advances the audio clock in timer-sized steps, as the browser would. */
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.025) {
      ctx.advance(0.025);
      ticker.fire();
    }
  };
  return { ctx, inst, run, ticker };
}

describe('renderTanpuraString', () => {
  it('is deterministic, finite and normalized', () => {
    const p = { hz: 140, sampleRate: 8000, duration: 2, jawari: 0.6, seed: 3 };
    const a = renderTanpuraString(p);
    const b = renderTanpuraString(p);
    expect(a).toEqual(b);
    let peak = 0;
    for (const v of a) {
      expect(Number.isFinite(v)).toBe(true);
      peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeCloseTo(0.9, 5);
    expect(a[0]).toBe(0); // starts from silence (no click)
    expect(Math.abs(a[a.length - 1]!)).toBeLessThan(1e-3); // ends in silence
  });

  it('renders the same samples in steps, pausing many times along a long string', async () => {
    const p = { hz: 140, sampleRate: 48000, duration: 2, jawari: 0.6, seed: 3 };
    const steps = tanpuraStringSteps(p);
    let pauses = 0;
    let r = steps.next();
    while (!r.done) {
      pauses++;
      r = steps.next();
    }
    expect(pauses).toBeGreaterThan(10); // 96 000 samples: a pause every 8192
    expect(r.value).toEqual(renderTanpuraString(p));
    expect(await runSliced(tanpuraStringSteps(p), 0)).toEqual(renderTanpuraString(p));
  });

  it('differs between seeds (natural variation between the two Sa strings)', () => {
    const p = { hz: 140, sampleRate: 8000, duration: 0.5, jawari: 0.6 };
    expect(renderTanpuraString({ ...p, seed: 1 })).not.toEqual(renderTanpuraString({ ...p, seed: 2 }));
  });

  it('has its fundamental at the requested pitch', () => {
    const sr = 8000;
    const hz = 125; // an exact number of cycles per 0.2 s window
    const x = renderTanpuraString({ hz, sampleRate: sr, duration: 1.5, jawari: 0, seed: 1 });
    const power = (f: number) => {
      let re = 0;
      let im = 0;
      const n = 1600;
      for (let j = 0; j < n; j++) {
        const i = 4000 + j;
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n); // Hann window
        re += w * x[i]! * Math.cos((2 * Math.PI * f * i) / sr);
        im += w * x[i]! * Math.sin((2 * Math.PI * f * i) / sr);
      }
      return re * re + im * im;
    };
    // Strong at the fundamental and its harmonics, nothing between them or below.
    expect(power(hz)).toBeGreaterThan(power(hz * 0.5) * 100);
    expect(power(hz)).toBeGreaterThan(power(hz * 1.5) * 100);
    expect(power(hz * 2)).toBeGreaterThan(power(hz * 1.5) * 100);
  });

  it('starts a few cents sharp and settles to pitch', () => {
    const sr = 16000;
    const hz = 200;
    const x = renderTanpuraString({ hz, sampleRate: sr, duration: 2, jawari: 0.6, seed: 4 });
    // Frequency with the most energy near the 3rd harmonic, in 0.25-cent steps.
    const peak = (t: number) => {
      const start = Math.floor(t * sr);
      const n = Math.floor(0.12 * sr);
      let best = 0;
      let bestC = 0;
      for (let c = -40; c <= 40; c += 0.25) {
        const f = 3 * hz * 2 ** (c / 1200);
        let re = 0;
        let im = 0;
        for (let j = 0; j < n; j++) {
          const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n);
          re += w * x[start + j]! * Math.cos((2 * Math.PI * f * j) / sr);
          im += w * x[start + j]! * Math.sin((2 * Math.PI * f * j) / sr);
        }
        const p = re * re + im * im;
        if (p > best) {
          best = p;
          bestC = c;
        }
      }
      return bestC;
    };
    const early = peak(0.01);
    const settled = peak(1.2);
    expect(Math.abs(settled)).toBeLessThan(1);
    expect(early - settled).toBeGreaterThan(1.5);
    expect(early - settled).toBeLessThan(10);
  });
});

describe('TanpuraInstrument', () => {
  it('plays continuously in the Hindustani order', async () => {
    const { inst, run, ctx } = await setup({ style: 'hindustani', speed: 60 });
    inst.start(0.1);
    run(12);
    // Every pluck plays a buffer, and the plucks keep coming for the whole run.
    expect(ctx.sources.length).toBeGreaterThanOrEqual(10);
    const last = inst.recentPlucks().at(-1)!.time;
    expect(last).toBeGreaterThan(10);
  });

  it('plays each string in turn and repeats the cycle', async () => {
    const { inst, run } = await setup({ style: 'hindustani', speed: 60 });
    inst.start(0);
    run(5.5);
    expect(inst.recentPlucks().map((p) => p.string)).toEqual([0, 1, 2, 3, 0]);
  });

  it('spaces the Hindustani and Carnatic cycles differently', async () => {
    const h = await setup({ style: 'hindustani', speed: 60 });
    h.inst.start(0);
    h.run(6.5);
    const c = await setup({ style: 'carnatic', speed: 60 });
    c.inst.start(0);
    c.run(6.5);
    const gaps = (p: readonly { time: number }[]) => p.slice(1).map((x, i) => Math.round(x.time - p[i]!.time));
    expect(gaps(h.inst.recentPlucks())).toEqual([1, 1, 1, 2, 1]);
    expect(gaps(c.inst.recentPlucks())).toEqual([2, 1, 1, 2]);
  });

  it('tunes the first string to Pa, Ma or Ni', async () => {
    const expected = { pa: 150, ma: 200 * (2 / 3), ni: 187.5 };
    for (const first of ['pa', 'ma', 'ni'] as const) {
      const inline = inlineStringRenderer();
      const render = vi.spyOn(inline, 'render');
      const { inst, run, ctx } = await setup({ firstString: first, speed: 60 }, 200, inline);
      const hz = render.mock.calls.flatMap(([params]) => params.map((p) => p.hz));
      expect(hz[0]).toBeCloseTo(expected[first], 3);
      inst.start(0);
      run(0.1);
      const src = ctx.sources[0] as FakeBufferSource;
      // The buffer was rendered at the string's pitch, so the rate is ~1 (± the 1.5-cent jitter).
      expect(src.playbackRate.value).toBeGreaterThan(0.998);
      expect(src.playbackRate.value).toBeLessThan(1.002);
      expect(inst.recentPlucks()[0]).toMatchObject({ string: 0 });
    }
  });

  it('keeps every string playable after many retunings fill the cache', async () => {
    const hz = (m: number) => midiToHz(m);
    const { inst, run, ctx } = await setup({ firstString: 'pa', speed: 60 }, hz(48));
    vi.useFakeTimers();
    try {
      const settle = () => vi.advanceTimersByTimeAsync(400);
      // Six pitches fill the cache (four strings each), then back to the first, then the first
      // string changes temperament and back: the bank must still hold all four strings.
      for (let m = 49; m <= 53; m++) {
        inst.setPitch(hz(m), 'just');
        await settle();
      }
      inst.setPitch(hz(48), 'just');
      await settle();
      inst.setPitch(hz(48), 'equal');
      await settle();
      inst.setPitch(hz(48), 'just');
      await settle();
    } finally {
      vi.useRealTimers();
    }
    inst.start(0);
    run(4.5);
    const plucked = new Set(inst.recentPlucks().map((p) => p.string));
    expect(plucked).toEqual(new Set([0, 1, 2, 3]));
    // Every pluck made a sound: none was skipped for a missing buffer.
    expect(ctx.sources.length).toBe(inst.recentPlucks().length);
  });

  it('leaves the first string silent when it is off', async () => {
    const { inst, run } = await setup({ firstString: 'off', speed: 60 });
    inst.start(0);
    // The first string's slot is kept as silence, so the rhythm of the cycle doesn't change.
    run(6.5);
    expect(inst.recentPlucks().map((p) => p.string)).toEqual([1, 2, 3, 1]);
  });

  it('changes pitch immediately, through the playback rate', async () => {
    const { inst, run, ctx } = await setup({ speed: 60 }, 200);
    inst.start(0);
    run(0.5);
    const ringing = ctx.sources[0] as FakeBufferSource;
    const before = ringing.playbackRate.value;
    inst.setPitch(200 * 2 ** (100 / 1200)); // up a semitone
    // The string that is already ringing slides up straight away.
    expect(ringing.playbackRate.value / before).toBeCloseTo(2 ** (100 / 1200), 3);
    run(1);
    const src = ctx.sources.at(-1) as FakeBufferSource;
    expect(src.playbackRate.value).toBeGreaterThan(1.055);
    expect(src.playbackRate.value).toBeLessThan(1.061);
  });

  it('retunes every voice that is still ringing, not only the latest per string', async () => {
    // One string plucked every count: each pluck overlaps the decay of the one before it.
    const { inst, run, ctx } = await setup({ style: 'custom', customPattern: [{ string: 1, counts: 1 }], speed: 240 });
    inst.start(0);
    run(0.6);
    const live = ctx.sources.filter((s) => s.stoppedAt === null || s.stoppedAt > ctx.currentTime);
    expect(live.length).toBeGreaterThan(1);
    const before = live.map((s) => s.playbackRate.value);
    inst.setPitch(200 * 2 ** (100 / 1200));
    live.forEach((s, i) => expect(s.playbackRate.value / before[i]!).toBeCloseTo(2 ** (100 / 1200), 3));
  });

  it('keeps the stop fade of a ringing string inside its remaining lifetime', async () => {
    // Voice A at 0; B queued for 0.4 has already scheduled A's quick damping and earlier stop.
    const { inst, run, ctx } = await setup({ style: 'custom', customPattern: [{ string: 1, counts: 1 }], speed: 150 });
    inst.start(0);
    run(0.3);
    const a = ctx.sources[0] as FakeBufferSource;
    const deadline = a.stoppedAt!;
    expect(deadline).toBeLessThan(1);
    const stopAt = ctx.currentTime;
    inst.stop(stopAt);
    const fade = (a.connections[0] as FakeGain).gain.events.filter((e) => e.type === 'target').at(-1)!;
    expect(fade.time).toBeCloseTo(stopAt, 9);
    // The fade reaches silence (8 time constants) before the source stops.
    expect(stopAt + fade.extra! * 8).toBeLessThanOrEqual(a.stoppedAt! + 1e-9);
    expect(a.stoppedAt!).toBeLessThanOrEqual(deadline + 1e-9);
  });

  it('cancels plucks that were queued for after the stop', async () => {
    const { inst, run, ctx } = await setup({ speed: 60 });
    inst.start(0);
    run(0.9); // the lookahead has queued the pluck due at 1 s
    const queued = ctx.sources.filter((s) => s.startedAt! > 0.95);
    expect(queued.length).toBeGreaterThan(0);
    inst.stop(ctx.currentTime);
    for (const s of queued) expect(s.stoppedAt).not.toBeNull();
    for (const s of queued) expect(s.stoppedAt!).toBeLessThanOrEqual(s.startedAt!);
    expect(inst.recentPlucks().every((p) => p.time < ctx.currentTime)).toBe(true);
  });

  it('can play after attach even if the pitch changed during the first render', async () => {
    let calls = 0;
    const inline = inlineStringRenderer();
    const slow: StringRenderer = {
      async render(params) {
        calls++;
        if (calls === 1) {
          // The player turns the pitch knob while the first render runs; the re-render it
          // schedules starts (and is still running) before this one finishes.
          inst.setPitch(210);
          await new Promise((r) => setTimeout(r, 300));
        } else {
          await new Promise((r) => setTimeout(r, 400)); // the re-render outlasts the first one
        }
        return inline.render(params);
      },
      dispose() {},
    };
    const ctx = new FakeAudioContext({ sampleRate: 8000 });
    ctx.state = 'running';
    const inst = new TanpuraInstrument(slow, (c) => new LookaheadClock(() => c.currentTime, new ManualTicker(), { lookahead: 0.2 }));
    inst.setPitch(200);
    inst.setConfig({ ...DEFAULT_TANPURA });
    await inst.attach(ctx as unknown as AudioContext, ctx.createGain() as unknown as AudioNode);
    expect(inst.ready).toBe(true);
  });

  it('changes speed while playing, without restarting the cycle', async () => {
    const { inst, run } = await setup({ style: 'hindustani', speed: 60 });
    inst.start(0);
    run(1.5);
    inst.setConfig({ ...DEFAULT_TANPURA, style: 'hindustani', speed: 120 });
    run(2);
    const p = inst.recentPlucks();
    expect(p.map((x) => x.string)).toEqual([0, 1, 2, 3, 0]);
    expect(p[2]!.time - p[1]!.time).toBeCloseTo(1, 1); // scheduled before the change
    expect(p[3]!.time - p[2]!.time).toBeCloseTo(0.5, 1);
  });

  it('stops scheduling when stopped and can start again', async () => {
    const { inst, run } = await setup({ speed: 60 });
    inst.start(0);
    run(2);
    inst.stop(2);
    const count = inst.recentPlucks().length;
    run(5);
    expect(inst.recentPlucks().length).toBe(count);
    expect(inst.playing).toBe(false);
    inst.start(8);
    run(1);
    expect(inst.recentPlucks().length).toBeGreaterThan(count);
  });

  it('damps a string that is plucked again', async () => {
    const { inst, run, ctx } = await setup({ style: 'custom', customPattern: [{ string: 1, counts: 1 }], speed: 60 });
    inst.start(0);
    run(1.5);
    const first = ctx.sources[0] as FakeBufferSource;
    expect(first.stoppedAt).toBeLessThan(1.5);
  });
});
