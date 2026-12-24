import { smoothSet, volumeToGain } from '../../audio/gain';
import type { OfflineRenderer } from '../../audio/render/OfflineRenderer';
import type { LookaheadClock, ScheduleTask } from '../../audio/scheduling/LookaheadClock';
import type { Instrument } from '../../audio/types';
import { strokesOf, type Tradition } from '../../music/tabla/bols';
import { DEFAULT_TABLA, bayanBendCents, type TablaConfig } from '../../music/tabla/config';
import type { ParsedTheka } from '../../music/tabla/notation';
import { TaalSequencer, type BeatEvent, type StrokeEvent } from '../../music/tabla/sequencer';
import { rng } from '../tanpura/synth';
import { isRinging, type StrokeKind, type StrokeRenderParams } from './strokes';

/** Variants rendered per stroke; the player picks among them so repeats differ. */
export const STROKE_VARIANTS = 3;
/**
 * How far each variant's Ge glide is from the setting. Variant 0 is exact: it is the only one
 * played when natural variation is off.
 */
export const GE_BEND_SPREAD: readonly number[] = [1, 0.8, 1.2];
const RERENDER_DELAY_MS = 250;
const MAX_CACHED_BUFFERS = 64;
const BEAT_LOG = 64;
/** How quickly a new stroke damps the same drum: closed strokes stop it almost at once. */
const DAMP_OPEN = 0.035;
const DAMP_CLOSED = 0.008;
/** Most a stroke is played late at full variation (humanized timing). */
const MAX_JITTER_S = 0.006;
/** Time constant of the glide to a new playback rate when the drums are retuned. */
const RETUNE_GLIDE_S = 0.03;

/**
 * Low-pass cutoff for a stroke played at `level` (1 is a full-strength stroke): a hand that
 * strikes harder excites more of the head's upper modes, so softer strokes are darker, not just
 * quieter. Full strength is left open (the buffers are voiced for it).
 */
export function toneCutoffHz(level: number): number {
  const l = Math.min(1, Math.max(0, level));
  return 1800 * 2 ** (l * 3.5);
}

type Drum = 'dayan' | 'bayan';

interface Voice {
  source: AudioBufferSourceNode;
  /** Softer strokes are darker as well as quieter. */
  tone: BiquadFilterNode;
  gain: GainNode;
  bufferHz: number;
  detune: number;
  start: number;
  /** The stop already scheduled by a damping or a cancel, or Infinity if none. */
  stopAt: number;
}

interface Sample {
  buffer: AudioBuffer;
  hz: number;
}

export type StrokeRenderer = OfflineRenderer<StrokeRenderParams>;

/**
 * The tabla: a TaalSequencer drives synthesized dayan and bayan strokes (see strokes.ts) through
 * separate gains, so each drum has its own level. A stroke damps the same drum's ringing (a closed
 * stroke almost at once), as the hand does on a real tabla. Tempo and theka changes take effect
 * while playing, within one scheduling window, without restarting.
 */
export class TablaInstrument implements Instrument {
  readonly id = 'tabla';
  readonly label = 'Tabla';

  private ctx: BaseAudioContext | null = null;
  private clock: LookaheadClock | null = null;
  private dayanGain: GainNode | null = null;
  private bayanGain: GainNode | null = null;
  private config: TablaConfig = DEFAULT_TABLA;
  private theka: ParsedTheka | null = null;
  private dayanHz = 277.18;
  private bayanHz = 103.83;
  private sequencer: TaalSequencer | null = null;
  /** Every stroke that is queued or still sounding, per drum, until its source ends. */
  private readonly voices: Record<Drum, Set<Voice>> = { dayan: new Set(), bayan: new Set() };
  private bank = new Map<StrokeKind, Sample[]>();
  private readonly cache = new Map<string, AudioBuffer>();
  private rerenderTimer: ReturnType<typeof setTimeout> | null = null;
  private renderGeneration = 0;
  private readonly random = rng(0x7ab1a);
  private readonly beats: BeatEvent[] = [];
  private isPlaying = false;
  private readonly task: ScheduleTask = (until, now) => this.schedule(until, now);

  constructor(
    private readonly renderer: StrokeRenderer,
    private readonly makeClock: (ctx: BaseAudioContext) => LookaheadClock,
  ) {}

  get playing(): boolean {
    return this.isPlaying;
  }

  get ready(): boolean {
    return this.bank.size > 0;
  }

  get tempo(): number {
    return this.sequencer?.currentTempo ?? this.config.tempo;
  }

  async attach(ctx: BaseAudioContext, output: AudioNode): Promise<void> {
    this.ctx = ctx;
    this.clock = this.makeClock(ctx);
    this.dayanGain = ctx.createGain();
    this.bayanGain = ctx.createGain();
    this.dayanGain.connect(output);
    this.bayanGain.connect(output);
    this.applyMix();
    await this.renderBank();
  }

  /** Sets the drums' pitches (see `tablaPitch`). */
  setPitch(dayanHz: number, bayanHz: number): void {
    if (!(dayanHz > 0) || !(bayanHz > 0)) return;
    if (dayanHz === this.dayanHz && bayanHz === this.bayanHz) return;
    this.dayanHz = dayanHz;
    this.bayanHz = bayanHz;
    this.retuneRinging();
    this.scheduleRerender();
  }

  setTheka(theka: ParsedTheka): void {
    if (theka === this.theka) return;
    this.theka = theka;
    if (!this.ctx || this.hasStrokesFor(theka)) {
      this.sequencer?.setTheka(theka);
      return;
    }
    // A Carnatic tala plays on the mridangam (or back to the tabla): its strokes aren't rendered
    // yet, so the change waits for them rather than playing silent beats. A render takes a
    // fraction of a second.
    void this.renderBank().then(() => {
      if (this.theka === theka) this.sequencer?.setTheka(theka);
    });
  }

  private hasStrokesFor(theka: ParsedTheka): boolean {
    const { dayan, bayan } = strokesOf(theka.tradition);
    return [...dayan, ...bayan].every((s) => this.bank.has(s));
  }

  /** The drums needed: the chosen theka's, and the playing one's until the switch at sam. */
  private traditions(): Tradition[] {
    const set = new Set<Tradition>();
    if (this.theka) set.add(this.theka.tradition);
    const playing = this.sequencer?.currentTheka;
    if (playing && this.isPlaying) set.add(playing.tradition);
    if (set.size === 0) set.add('hindustani');
    return [...set];
  }

  setConfig(config: TablaConfig): void {
    const prev = this.config;
    this.config = config;
    if (!this.ctx) return;
    if (prev.bayanGlide !== config.bayanGlide) this.scheduleRerender();
    this.applyMix();
    this.sequencer?.setTempo(config.tempo, (this.ctx as AudioContext).currentTime);
  }

  start(when: number): void {
    if (!this.ctx || !this.clock || !this.theka || this.isPlaying) return;
    this.isPlaying = true;
    this.beats.length = 0;
    this.sequencer = new TaalSequencer(this.theka, this.config.tempo, when);
    this.clock.add(this.task);
  }

  stop(when: number): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.clock?.remove(this.task);
    this.sequencer = null;
    // Drop beats scheduled after the stop, so the display doesn't run on.
    while (this.beats.length > 0 && this.beats[this.beats.length - 1]!.time >= when) this.beats.pop();
    for (const drum of ['dayan', 'bayan'] as const) {
      // Strokes the lookahead already queued for after the stop must not sound.
      for (const v of this.voices[drum]) if (v.start >= when) this.cancel(drum, v, when);
      // Let the drums ring out briefly rather than cutting them.
      this.damp(drum, when, 0.12);
    }
  }

  resync(now: number): void {
    this.beats.length = 0;
    this.sequencer?.reset(now + 0.05);
  }

  /** Recent matra starts (some a little in the future), oldest first. */
  recentBeats(): readonly BeatEvent[] {
    return this.beats;
  }

  dispose(): void {
    this.stop(this.ctx ? (this.ctx as AudioContext).currentTime : 0);
    if (this.rerenderTimer) clearTimeout(this.rerenderTimer);
    this.renderer.dispose();
    this.cache.clear();
  }

  // ---------------------------------------------------------------------------------------------

  private schedule(until: number, now: number): void {
    if (!this.sequencer) return;
    const { strokes, beats } = this.sequencer.advance(until);
    for (const b of beats) {
      this.beats.push(b);
      if (this.beats.length > BEAT_LOG) this.beats.shift();
    }
    for (const s of strokes) this.play(s, now);
  }

  private play(ev: StrokeEvent, now: number): void {
    const v = this.config.variation / 100;
    // Natural variation: a few ms late at most (never early, never before now), level and pitch.
    const time = Math.max(ev.time + this.random() * v * MAX_JITTER_S, now);
    const level = ev.velocity * (1 + (this.random() * 2 - 1) * 0.12 * v);
    if (ev.dayan) this.strike('dayan', ev.dayan, time, level, v);
    if (ev.bayan) this.strike('bayan', ev.bayan, time, level, v);
  }

  private strike(drum: Drum, stroke: StrokeKind, time: number, level: number, variation: number): void {
    const ctx = this.ctx!;
    const samples = this.bank.get(stroke);
    const out = drum === 'dayan' ? this.dayanGain : this.bayanGain;
    if (!samples || samples.length === 0 || !out) return;
    // With natural variation off every stroke is the same exact sample; on, one of the variants.
    const pick = Math.floor(this.random() * samples.length);
    const sample = samples[variation > 0 ? pick : 0]!;
    const targetHz = drum === 'dayan' ? this.dayanHz : this.bayanHz;
    const detune = 2 ** (((this.random() * 2 - 1) * 4 * variation) / 1200);

    this.damp(drum, time, isRinging(stroke) ? DAMP_OPEN : DAMP_CLOSED);

    const source = ctx.createBufferSource();
    source.buffer = sample.buffer;
    source.playbackRate.value = (targetHz / sample.hz) * detune;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    tone.frequency.value = Math.min(toneCutoffHz(level), ctx.sampleRate * 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0, Math.min(1.2, level)), time);
    source.connect(tone);
    tone.connect(gain);
    gain.connect(out);
    const voice: Voice = {
      source,
      tone,
      gain,
      bufferHz: sample.hz,
      detune,
      start: time,
      stopAt: Infinity,
    };
    source.start(time);
    source.onended = () => {
      tone.disconnect();
      gain.disconnect();
      this.voices[drum].delete(voice);
    };
    this.voices[drum].add(voice);
  }

  /**
   * Damps every stroke of `drum` that starts before `time`, from `time` on.
   *
   * Every voice still in the set counts as sounding: a voice leaves the set when its source
   * reports that it ended. No end time is estimated from the buffer length and playback rate,
   * because retuning glides the rate and any estimate can come out early. Damping a voice that
   * has just ended is harmless.
   */
  private damp(drum: Drum, time: number, timeConstant: number): void {
    for (const v of this.voices[drum]) {
      if (v.start >= time || v.stopAt <= time) continue;
      // Never stretch a fade past a stop an earlier damping already set: the fade must reach
      // silence before the source stops, or it would cut off. (A buffer that runs out by itself
      // ends silent, so a fade outlasting it is fine.)
      const tc = Math.min(timeConstant, (v.stopAt - time) / 8);
      v.gain.gain.cancelScheduledValues(time);
      v.gain.gain.setTargetAtTime(0, time, tc);
      const stopAt = time + tc * 8;
      if (stopAt < v.stopAt) {
        stopSource(v.source, stopAt);
        v.stopAt = stopAt;
      }
    }
  }

  /** Silences a queued stroke before it starts. */
  private cancel(drum: Drum, v: Voice, when: number): void {
    v.gain.gain.cancelScheduledValues(0);
    v.gain.gain.setValueAtTime(0, Math.min(when, v.start));
    stopSource(v.source, Math.min(when, v.start));
    v.stopAt = Math.min(v.stopAt, v.start);
    this.voices[drum].delete(v);
    v.tone.disconnect();
    v.gain.disconnect();
  }

  private retuneRinging(): void {
    if (!this.ctx) return;
    const now = (this.ctx as AudioContext).currentTime;
    for (const drum of ['dayan', 'bayan'] as const) {
      const hz = drum === 'dayan' ? this.dayanHz : this.bayanHz;
      for (const v of this.voices[drum]) {
        // Everything not yet stopped, however the rate has moved its natural end (see `damp`).
        if (v.stopAt <= now) continue;
        smoothSet(v.source.playbackRate, (hz / v.bufferHz) * v.detune, now, RETUNE_GLIDE_S);
      }
    }
  }

  private applyMix(): void {
    if (!this.ctx || !this.dayanGain || !this.bayanGain) return;
    const now = (this.ctx as AudioContext).currentTime;
    smoothSet(this.dayanGain.gain, volumeToGain(this.config.dayan), now);
    smoothSet(this.bayanGain.gain, volumeToGain(this.config.bayan), now);
  }

  private scheduleRerender(): void {
    if (!this.ctx) return;
    if (this.rerenderTimer) clearTimeout(this.rerenderTimer);
    this.rerenderTimer = setTimeout(() => {
      this.rerenderTimer = null;
      void this.renderBank();
    }, RERENDER_DELAY_MS);
  }

  /** Renders every stroke variant at the current pitches (reusing cached ones). */
  private async renderBank(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const generation = ++this.renderGeneration;
    const wanted: { stroke: StrokeKind; hz: number; variant: number; bend: number; key: string }[] = [];
    const bend = bayanBendCents(this.config.bayanGlide);
    for (const tradition of this.traditions()) {
      const { dayan, bayan } = strokesOf(tradition);
      for (const stroke of dayan) {
        for (let v = 0; v < STROKE_VARIANTS; v++) wanted.push({ stroke, hz: this.dayanHz, variant: v, bend: 0, key: `${stroke}:${this.dayanHz.toFixed(2)}:${v}` });
      }
      for (const stroke of bayan) {
        for (let v = 0; v < STROKE_VARIANTS; v++) {
          const b = stroke === 'ge' ? bend * GE_BEND_SPREAD[v]! : 0;
          wanted.push({ stroke, hz: this.bayanHz, variant: v, bend: b, key: `${stroke}:${this.bayanHz.toFixed(2)}:${b.toFixed(1)}:${v}` });
        }
      }
    }
    // Hold on to every buffer this bank needs before rendering: inserting new ones can evict
    // older entries from the cache, and the bank must not lose them.
    const retained = new Map<string, AudioBuffer>();
    for (const w of wanted) {
      const hit = this.cache.get(w.key);
      if (hit) {
        retained.set(w.key, hit);
        this.remember(w.key, hit);
      }
    }
    const missing = wanted.filter((w) => !retained.has(w.key));
    if (missing.length > 0) {
      const data = await this.renderer.render(
        missing.map((w) => ({ stroke: w.stroke, hz: w.hz, bend: w.bend, sampleRate: ctx.sampleRate, seed: 101 + w.variant * 7919 + w.stroke.charCodeAt(0) * 31 })),
      );
      missing.forEach((w, i) => {
        const samples = data[i]!;
        const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
        buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
        this.remember(w.key, buffer);
        retained.set(w.key, buffer);
      });
    }
    // A newer render started while this one ran: let it decide, unless there is nothing to play
    // yet. Then this one is published so playback can start (pitch is bridged by playback rate).
    if (generation !== this.renderGeneration && this.ready) return;
    const bank = new Map<StrokeKind, Sample[]>();
    for (const w of wanted) {
      const buffer = retained.get(w.key);
      if (!buffer) continue;
      const list = bank.get(w.stroke) ?? [];
      list.push({ buffer, hz: w.hz });
      bank.set(w.stroke, list);
    }
    this.bank = bank;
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

function stopSource(source: AudioBufferSourceNode, when: number): void {
  try {
    source.stop(when);
  } catch {
    // Some browsers refuse a second stop(); the gain is already at or falling to zero.
  }
}
