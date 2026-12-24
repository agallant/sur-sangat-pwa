import { dbToGain, smoothSet } from '../../audio/gain';
import type { LookaheadClock, ScheduleTask } from '../../audio/scheduling/LookaheadClock';
import type { Instrument } from '../../audio/types';
import { DEFAULT_TANPURA, ringSeconds, toneShelves, type TanpuraConfig } from '../../music/tanpura/config';
import { PluckSequencer, patternFor, type PluckEvent } from '../../music/tanpura/pattern';
import { STRING_COUNT, tuneStrings } from '../../music/tanpura/strings';
import type { Temperament } from '../../music/tuning/pitch';
import { rng } from './synth';
import type { StringRenderer } from './renderer';

/** Length of each rendered string buffer: the longest ring time plus its fade. */
const BUFFER_SECONDS = 7.5;
const MAX_CACHED_BUFFERS = 24;
/** Re-render after the pitch or jawari has stopped changing for this long. */
const RERENDER_DELAY_MS = 250;
/** How long a re-plucked string takes to damp its previous vibration. */
const DAMP_TIME_CONSTANT = 0.04;
/** Slight left-right placement of the four strings, as on a real instrument. */
const STRING_PAN = [-0.22, -0.07, 0.07, 0.22];

interface StringBuffer {
  buffer: AudioBuffer;
  /** Frequency the buffer was rendered at; playbackRate bridges to the current pitch. */
  hz: number;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** Frequency of the buffer (for retuning while ringing). */
  bufferHz: number;
  /** Per-pluck detune factor (natural variation). */
  detune: number;
  /** When it starts sounding (it may be queued a little ahead). */
  start: number;
  end: number;
}

export interface TanpuraPluck {
  time: number;
  string: number;
}

/**
 * The four-string drone. Each pluck plays a synthesized string buffer (see synth.ts) through its
 * own gain, with a little variation in timing, level and tuning so no two cycles are identical.
 * A re-plucked string damps its previous vibration; different strings ring over each other.
 * Pitch changes are immediate (playback rate), and the strings are re-rendered at the new pitch in
 * the background so the timbre stays natural.
 */
export class TanpuraInstrument implements Instrument {
  readonly id = 'tanpura';
  readonly label = 'Tanpura';

  private ctx: BaseAudioContext | null = null;
  private clock: LookaheadClock | null = null;
  private stringGains: GainNode[] = [];
  private lowShelf: BiquadFilterNode | null = null;
  private highShelf: BiquadFilterNode | null = null;
  private config: TanpuraConfig = DEFAULT_TANPURA;
  private saHz = 138.59;
  private temperament: Temperament = 'just';
  private sequencer: PluckSequencer | null = null;
  /** Every voice that is sounding or queued, per string, until it ends. */
  private readonly voices: Set<Voice>[] = Array.from({ length: STRING_COUNT }, () => new Set<Voice>());
  private bank: (StringBuffer | null)[] = Array.from({ length: STRING_COUNT }, () => null);
  private readonly cache = new Map<string, AudioBuffer>();
  private rerenderTimer: ReturnType<typeof setTimeout> | null = null;
  private renderGeneration = 0;
  private readonly random = rng(0x5a7a);
  private readonly log: TanpuraPluck[] = [];
  private isPlaying = false;
  private readonly task: ScheduleTask = (until) => this.schedule(until);

  constructor(
    private readonly renderer: StringRenderer,
    private readonly makeClock: (ctx: BaseAudioContext) => LookaheadClock,
  ) {}

  get playing(): boolean {
    return this.isPlaying;
  }

  /** True once the string sounds have been prepared. */
  get ready(): boolean {
    return this.bank.some((b) => b !== null);
  }

  async attach(ctx: BaseAudioContext, output: AudioNode): Promise<void> {
    this.ctx = ctx;
    this.clock = this.makeClock(ctx);
    this.lowShelf = ctx.createBiquadFilter();
    this.lowShelf.type = 'lowshelf';
    this.lowShelf.frequency.value = 280;
    this.highShelf = ctx.createBiquadFilter();
    this.highShelf.type = 'highshelf';
    this.highShelf.frequency.value = 2600;
    this.lowShelf.connect(this.highShelf);
    this.highShelf.connect(output);
    const canPan = typeof (ctx as AudioContext).createStereoPanner === 'function';
    this.stringGains = Array.from({ length: STRING_COUNT }, (_, i) => {
      const g = ctx.createGain();
      if (canPan) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = STRING_PAN[i]!;
        g.connect(pan);
        pan.connect(this.lowShelf!);
      } else {
        g.connect(this.lowShelf!);
      }
      return g;
    });
    this.applyMix();
    await this.renderBank();
  }

  /** Sets Sa (in Hz, fine tuning included) and how the first string is tuned against it. */
  setPitch(saHz: number, temperament: Temperament = this.temperament): void {
    if (!(saHz > 0) || (saHz === this.saHz && temperament === this.temperament)) return;
    this.saHz = saHz;
    this.temperament = temperament;
    this.retuneRinging();
    this.scheduleRerender();
  }

  setConfig(config: TanpuraConfig): void {
    const prev = this.config;
    this.config = config;
    if (!this.ctx) return;
    this.applyMix();
    if (prev.style !== config.style || prev.customPattern !== config.customPattern) {
      this.sequencer?.setPattern(patternFor(config.style, config.customPattern));
    }
    if (prev.speed !== config.speed) this.sequencer?.setSpeed(config.speed);
    if (prev.firstString !== config.firstString || prev.jawari !== config.jawari) this.scheduleRerender();
  }

  start(when: number): void {
    if (!this.ctx || !this.clock || this.isPlaying) return;
    this.isPlaying = true;
    this.sequencer = new PluckSequencer(patternFor(this.config.style, this.config.customPattern), this.config.speed, when);
    this.clock.add(this.task);
  }

  stop(when: number): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.clock?.remove(this.task);
    this.sequencer = null;
    // Plucks queued for after the stop never sound; ringing strings fade out naturally.
    for (let i = 0; i < STRING_COUNT; i++) {
      for (const v of this.voices[i]!) {
        if (v.start >= when) this.cancel(i, v, when);
      }
      this.damp(i, when, 0.35);
    }
    while (this.log.length > 0 && this.log[this.log.length - 1]!.time >= when) this.log.pop();
  }

  resync(now: number): void {
    this.sequencer?.reset(now + 0.05);
  }

  /** The most recent plucks (scheduled, possibly a little in the future), newest last. */
  recentPlucks(): readonly TanpuraPluck[] {
    return this.log;
  }

  dispose(): void {
    this.stop(this.ctx ? (this.ctx as AudioContext).currentTime : 0);
    if (this.rerenderTimer) clearTimeout(this.rerenderTimer);
    this.renderer.dispose();
    this.cache.clear();
  }

  // ---------------------------------------------------------------------------------------------

  private schedule(until: number): void {
    if (!this.sequencer) return;
    for (const ev of this.sequencer.advance(until)) this.pluck(ev);
  }

  private pluck(ev: PluckEvent): void {
    const ctx = this.ctx!;
    const sb = this.bank[ev.string];
    const tuning = tuneStrings(this.saHz, this.config.firstString, this.temperament)[ev.string]!;
    if (!sb || tuning.hz === null) return;

    // Natural variation: up to 8 ms late, ±1.5 dB, ±1.5 cents.
    const time = Math.max(ev.time + this.random() * 0.008, (ctx as AudioContext).currentTime);
    const velocity = dbToGain((this.random() * 2 - 1) * 1.5);
    const detune = 2 ** (((this.random() * 2 - 1) * 1.5) / 1200);

    this.damp(ev.string, time, DAMP_TIME_CONSTANT);

    const source = ctx.createBufferSource();
    source.buffer = sb.buffer;
    source.playbackRate.value = (tuning.hz / sb.hz) * detune;
    const gain = ctx.createGain();
    const ring = ringSeconds(this.config.sustain);
    gain.gain.setValueAtTime(velocity, time);
    // Hold, then fade over the last part of the ring time.
    gain.gain.setTargetAtTime(0, time + ring * 0.55, ring * 0.15);
    source.connect(gain);
    gain.connect(this.stringGains[ev.string]!);
    const end = time + Math.min(ring * 1.3, sb.buffer.duration / source.playbackRate.value);
    source.start(time);
    source.stop(end);
    const voice: Voice = { source, gain, bufferHz: sb.hz, detune, start: time, end };
    source.onended = () => {
      gain.disconnect();
      this.voices[ev.string]!.delete(voice);
    };
    this.voices[ev.string]!.add(voice);

    this.log.push({ time, string: ev.string });
    if (this.log.length > 16) this.log.shift();
  }

  /** Damps every vibration of the string that started before `time`, from `time` on. */
  private damp(string: number, time: number, timeConstant: number): void {
    for (const v of this.voices[string]!) {
      if (v.start >= time || v.end <= time) continue;
      // Never stretch a fade past the voice's end (an earlier damping may already have set a
      // stop): the fade must reach silence before the source stops, or it would cut off.
      const tc = Math.min(timeConstant, (v.end - time) / 8);
      v.gain.gain.cancelScheduledValues(time);
      v.gain.gain.setTargetAtTime(0, time, tc);
      const stopAt = time + tc * 8;
      if (stopAt < v.end) {
        this.stopSource(v.source, stopAt);
        v.end = stopAt;
      }
    }
  }

  /** Cancels a queued pluck: stopping a source at or before its start means it never plays. */
  private cancel(string: number, v: Voice, when: number): void {
    v.gain.gain.cancelScheduledValues(0);
    v.gain.gain.setValueAtTime(0, Math.min(when, v.start));
    this.stopSource(v.source, Math.min(when, v.start));
    v.end = Math.min(when, v.start);
    this.voices[string]!.delete(v);
  }

  private stopSource(source: AudioBufferSourceNode, when: number): void {
    try {
      source.stop(when);
    } catch {
      // Some browsers refuse a second stop(); the gain is already at or falling to zero.
    }
  }

  private retuneRinging(): void {
    if (!this.ctx) return;
    const now = (this.ctx as AudioContext).currentTime;
    const tunings = tuneStrings(this.saHz, this.config.firstString, this.temperament);
    this.voices.forEach((set, i) => {
      const hz = tunings[i]!.hz;
      if (!hz) return;
      for (const v of set) {
        if (v.end > now) smoothSet(v.source.playbackRate, (hz / v.bufferHz) * v.detune, now, 0.03);
      }
    });
  }

  private applyMix(): void {
    if (!this.ctx || !this.lowShelf || !this.highShelf) return;
    const now = (this.ctx as AudioContext).currentTime;
    this.config.levels.forEach((level, i) => {
      const off = i === 0 && this.config.firstString === 'off';
      const g = this.stringGains[i];
      // String levels are balance trims around the instrument volume: linear, not tapered.
      if (g) smoothSet(g.gain, off ? 0 : level / 100, now);
    });
    const { lowDb, highDb } = toneShelves(this.config.tone);
    smoothSet(this.lowShelf.gain, lowDb, now, 0.05);
    smoothSet(this.highShelf.gain, highDb, now, 0.05);
  }

  private scheduleRerender(): void {
    if (!this.ctx) return;
    if (this.rerenderTimer) clearTimeout(this.rerenderTimer);
    this.rerenderTimer = setTimeout(() => {
      this.rerenderTimer = null;
      void this.renderBank();
    }, RERENDER_DELAY_MS);
  }

  /** Makes sure there is a buffer for each string at (close to) the current pitch. */
  private async renderBank(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const generation = ++this.renderGeneration;
    const tunings = tuneStrings(this.saHz, this.config.firstString, this.temperament);
    const jawari = this.config.jawari / 100;
    const keyFor = (hz: number, i: number) => `${i}:${hz.toFixed(2)}:${jawari.toFixed(2)}`;
    // Hold on to every buffer this bank needs before rendering: inserting new ones can evict
    // older entries from the cache, and the bank must not lose them.
    const retained = new Map<number, AudioBuffer>();
    for (const t of tunings) {
      if (t.hz === null) continue;
      const key = keyFor(t.hz, t.index);
      const hit = this.cache.get(key);
      if (hit) {
        retained.set(t.index, hit);
        this.remember(key, hit);
      }
    }
    const missing = tunings.filter((t) => t.hz !== null && !retained.has(t.index));
    if (missing.length > 0) {
      const data = await this.renderer.render(
        missing.map((t) => ({
          hz: t.hz!,
          sampleRate: ctx.sampleRate,
          duration: BUFFER_SECONDS,
          jawari,
          // The two Sa strings get different seeds, so the pair beats and shimmers like a real jodi.
          seed: 1 + t.index * 7919 + Math.round(t.hz! * 10),
        })),
      );
      missing.forEach((t, i) => {
        const samples = data[i]!;
        const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
        buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
        this.remember(keyFor(t.hz!, t.index), buffer);
        retained.set(t.index, buffer);
      });
    }
    // A newer render started while this one ran: let it decide, unless there is nothing to play
    // yet. Then this one is published so playback can start (pitch is bridged by playback rate).
    if (generation !== this.renderGeneration && this.ready) return;
    this.bank = tunings.map((t) => {
      if (t.hz === null) return null;
      const buffer = retained.get(t.index);
      return buffer ? { buffer, hz: t.hz } : null;
    });
  }

  private remember(key: string, buffer: AudioBuffer): void {
    this.cache.delete(key);
    this.cache.set(key, buffer);
    while (this.cache.size > MAX_CACHED_BUFFERS) {
      const oldest = this.cache.keys().next().value as string;
      this.cache.delete(oldest);
    }
  }
}
