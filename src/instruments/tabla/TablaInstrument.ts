import { smoothSet, volumeToGain } from '../../audio/gain';
import type { OfflineRenderer } from '../../audio/render/OfflineRenderer';
import type { LookaheadClock, ScheduleTask } from '../../audio/scheduling/LookaheadClock';
import type { Instrument } from '../../audio/types';
import { strokesOf, type Tradition } from '../../music/tabla/bols';
import { DEFAULT_TABLA, bayanBendCents, type TablaConfig } from '../../music/tabla/config';
import type { ParsedTheka } from '../../music/tabla/notation';
import { TaalSequencer, type BeatEvent, type StrokeEvent, type TempoRamp } from '../../music/tabla/sequencer';
import type { RampSettings } from '../../music/tabla/tempo';
import { lehraById, lehraSaHz, notesInMatra, type Lehra, type LehraNote } from '../../music/lehra/lehra';
import { swaraRatio, type Swara } from '../../music/tuning/intervals';
import type { Temperament } from '../../music/tuning/pitch';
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

/** What the tabla is heard playing: the theka and the tempo. */
export interface HeardBeat {
  theka: ParsedTheka;
  tempo: number;
}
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

/** A sounding lehra note: a few oscillators (the reeds) through one envelope. */
interface LehraVoice {
  oscillators: OscillatorNode[];
  gain: GainNode;
  start: number;
  stopAt: number;
  /** The note's swara and octave, so a change of Sa or temperament can retune it. */
  swara: Swara;
  octave: number;
  /** When the release begins. */
  end: number;
  /** Beat position where the note ends, so a tempo change can move its end; null once cut. */
  endPos: number | null;
  /** When that beat position falls, as last timed. */
  endAt: number;
  /**
   * Scheduling has reached the end: the stroke or note after it is queued at that time, so a
   * tempo change no longer moves it.
   */
  committed: boolean;
}

/** Each oscillator of a lehra note, as a multiple of the note's pitch: type, pitch, level. */
const LEHRA_PARTS: readonly [OscillatorType, number, number][] = [
  // Two reeds a few cents apart (the slow beating of a harmonium's double reed), and a softer
  // square an octave down for body.
  ['sawtooth', 2 ** (-3 / 1200), 0.5],
  ['sawtooth', 2 ** (3 / 1200), 0.5],
  ['square', 0.5, 0.18],
];

/** Envelope of a lehra note: a reed's soft attack, and a short release so notes join smoothly. */
const LEHRA_ATTACK_S = 0.035;
const LEHRA_RELEASE_S = 0.09;
/** Level of the lehra at full setting, against the drums. */
const LEHRA_LEVEL = 0.32;

/** Level of the count-in strokes: the first a little stronger, like a spoken "one". */
const COUNT_IN_FIRST = 0.75;
const COUNT_IN_REST = 0.55;

function rampOf(r: RampSettings): TempoRamp | null {
  return r.on ? { step: r.step, everyCycles: r.every, target: r.target } : null;
}

function sameRamp(a: RampSettings, b: RampSettings): boolean {
  return a.on === b.on && a.step === b.step && a.every === b.every && a.target === b.target;
}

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
  private lehraGain: GainNode | null = null;
  private lehraTone: BiquadFilterNode | null = null;
  private readonly lehraVoices = new Set<LehraVoice>();
  /**
   * Lehra notes of matras already scheduled that start beyond the lookahead (the later parts of
   * a split matra). They are timed when the lookahead reaches them, from the matra's duration
   * then, so a tempo change in between moves them with the theka.
   */
  private readonly lehraPending: { beat: BeatEvent; note: LehraNote }[] = [];
  /** The theka of the last matra whose lehra notes were queued. */
  private lehraTheka: ParsedTheka | null = null;
  private lehraSa = 277.18;
  private temperament: Temperament = 'just';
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
  private readonly tempoListeners = new Set<(tempo: number) => void>();
  /** Last tempo the sequencer was seen to reach, so each change is announced once. */
  private scheduledTempo = 0;
  /** The latest start of a lehra note queued: its time is fixed, so a tempo change starts after it. */
  private lehraQueuedUntil = 0;
  /** A tempo this instrument announced, expected back once through `setConfig` (and ignored). */
  private echoTempo: number | null = null;
  private readonly tempoTimers = new Set<ReturnType<typeof setTimeout>>();
  private readonly heardListeners = new Set<(heard: HeardBeat) => void>();
  /** Theka and tempo of the last beat queued for `onHeard`, so each change is reported once. */
  private scheduledHeard: HeardBeat | null = null;
  /** Reports waiting for their beat to sound, with the beat's audio time. */
  private readonly heardTimers = new Map<ReturnType<typeof setTimeout>, { time: number; heard: HeardBeat }>();
  private countInEnd = 0;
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

  /** Audio time the count-in ends (sam), or 0 when there is none. */
  get countInUntil(): number {
    return this.countInEnd;
  }

  /**
   * Calls `listener` when the tempo changes by itself (a ramp step), at the moment that sam is
   * heard, so the tempo shown follows the sound.
   */
  onTempoChange(listener: (tempo: number) => void): () => void {
    this.tempoListeners.add(listener);
    return () => this.tempoListeners.delete(listener);
  }

  /**
   * The player chose this tempo. Applied even when the settings already hold it: a ramp step can
   * be scheduled (in the lookahead) but not yet heard, so the tempo shown isn't the one queued.
   */
  chooseTempo(tempo: number): void {
    if (this.ctx) this.applyTempo(tempo);
  }

  /**
   * Calls `listener` with the theka and tempo the tabla plays, when they are first heard after a
   * start and whenever either changes, at the moment that beat sounds. A change queued and then
   * cancelled by a stop is never reported.
   */
  onHeard(listener: (heard: HeardBeat) => void): () => void {
    this.heardListeners.add(listener);
    return () => this.heardListeners.delete(listener);
  }

  /** Sets the tempo from now on, dropping ramp steps queued but not yet announced. */
  private applyTempo(tempo: number): void {
    // A step announced after this would overwrite the player's tempo in the settings.
    for (const t of this.tempoTimers) clearTimeout(t);
    this.tempoTimers.clear();
    const now = (this.ctx as AudioContext).currentTime;
    // From after the last queued stroke (the sequencer sees to that) and lehra note, so beat
    // positions keep the times already queued for them.
    this.sequencer?.setTempo(tempo, Math.max(now, this.lehraQueuedUntil));
    this.scheduledTempo = this.sequencer?.currentTempo ?? 0;
    this.retimeLehra(now);
  }

  async attach(ctx: BaseAudioContext, output: AudioNode): Promise<void> {
    this.ctx = ctx;
    this.clock = this.makeClock(ctx);
    this.dayanGain = ctx.createGain();
    this.bayanGain = ctx.createGain();
    this.dayanGain.connect(output);
    this.bayanGain.connect(output);
    // The lehra: a warm reed sound, low-passed like a harmonium heard across a room.
    this.lehraTone = ctx.createBiquadFilter();
    this.lehraTone.type = 'lowpass';
    this.lehraTone.frequency.value = 2400;
    this.lehraTone.Q.value = 0.7;
    this.lehraGain = ctx.createGain();
    this.lehraTone.connect(this.lehraGain);
    this.lehraGain.connect(output);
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

  /** Sa and temperament for the lehra's melody. */
  setLehraTuning(saHz: number, temperament: Temperament): void {
    if (!(saHz > 0)) return;
    const sa = lehraSaHz(saHz);
    if (sa === this.lehraSa && temperament === this.temperament) return;
    this.lehraSa = sa;
    this.temperament = temperament;
    // Notes sounding or queued glide to the new tuning, as the drums and the tanpura do.
    if (!this.ctx) return;
    const now = (this.ctx as AudioContext).currentTime;
    for (const v of this.lehraVoices) {
      if (v.stopAt <= now) continue;
      const hz = this.lehraHz(v.swara, v.octave);
      v.oscillators.forEach((o, i) => smoothSet(o.frequency, hz * LEHRA_PARTS[i]![1], now, RETUNE_GLIDE_S));
    }
  }

  private lehraHz(swara: Swara, octave: number): number {
    return this.lehraSa * swaraRatio(swara, this.temperament) * 2 ** octave;
  }

  /** The lehra that will sound with the current theka, or null (off, or a different length). */
  get lehra(): Lehra | null {
    const l = lehraById(this.config.lehra.id);
    const matras = (this.sequencer?.currentTheka ?? this.theka)?.matras.length;
    return l && l.matras === matras ? l : null;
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
    // Another melody, or none: what the previous one queued or is sounding must not carry on.
    if (prev.lehra.id !== config.lehra.id) this.dropLehra((this.ctx as AudioContext).currentTime);
    this.applyMix();
    if (config.tempo !== prev.tempo) {
      if (config.tempo === this.echoTempo) {
        // Our own ramp step coming back from the settings: the sequencer is already there, or
        // past it if the lookahead ran ahead.
        this.echoTempo = null;
      } else {
        this.applyTempo(config.tempo);
      }
    }
    if (!sameRamp(prev.ramp, config.ramp)) this.sequencer?.setRamp(rampOf(config.ramp));
  }

  start(when: number): void {
    if (!this.ctx || !this.clock || !this.theka || this.isPlaying) return;
    this.isPlaying = true;
    this.beats.length = 0;
    this.lehraTheka = null;
    const spm = 60 / this.config.tempo;
    const count = this.config.countIn;
    for (let i = 0; i < count; i++) this.strike('dayan', 'te', when + i * spm, i === 0 ? COUNT_IN_FIRST : COUNT_IN_REST, 0);
    this.countInEnd = count > 0 ? when + count * spm : 0;
    this.sequencer = new TaalSequencer(this.theka, this.config.tempo, when + count * spm);
    this.sequencer.setRamp(rampOf(this.config.ramp));
    this.scheduledTempo = this.config.tempo;
    this.lehraQueuedUntil = 0;
    this.scheduledHeard = null;
    this.clock.add(this.task);
  }

  stop(when: number): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.clock?.remove(this.task);
    this.sequencer = null;
    this.countInEnd = 0;
    for (const t of this.tempoTimers) clearTimeout(t);
    this.tempoTimers.clear();
    for (const [t, pending] of this.heardTimers) {
      clearTimeout(t);
      // A beat that sounded before the stop was heard, even if its timer hasn't run yet.
      if (pending.time < when) for (const l of this.heardListeners) l(pending.heard);
    }
    this.heardTimers.clear();
    this.scheduledHeard = null;
    // Drop beats scheduled after the stop, so the display doesn't run on.
    while (this.beats.length > 0 && this.beats[this.beats.length - 1]!.time >= when) this.beats.pop();
    for (const drum of ['dayan', 'bayan'] as const) {
      // Strokes the lookahead already queued for after the stop must not sound.
      for (const v of this.voices[drum]) if (v.start >= when) this.cancel(drum, v, when);
      // Let the drums ring out briefly rather than cutting them.
      this.damp(drum, when, 0.12);
    }
    this.dropLehra(when);
  }

  resync(now: number): void {
    this.beats.length = 0;
    this.dropLehra(now);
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
    // A ramp steps the tempo only at a sam, which no lehra note crosses, so notes already queued
    // keep their timing; notes queued from here are timed at the new tempo.
    const { strokes, beats } = this.sequencer.advance(until);
    for (const b of beats) {
      this.beats.push(b);
      if (this.beats.length > BEAT_LOG) this.beats.shift();
      if (b.tempo !== this.scheduledTempo) {
        this.scheduledTempo = b.tempo;
        this.announceTempo(b.tempo, b.time - now);
      }
      const h = this.scheduledHeard;
      if (!h || h.theka !== b.theka || h.tempo !== b.tempo) {
        const heard = { theka: b.theka, tempo: b.tempo };
        this.scheduledHeard = heard;
        const timer = setTimeout(() => {
          this.heardTimers.delete(timer);
          for (const l of this.heardListeners) l(heard);
        }, Math.max(0, (b.time - now) * 1000));
        this.heardTimers.set(timer, { time: b.time, heard });
      }
      this.queueLehra(b, now);
    }
    this.playLehra(until, now);
    // Ends this pass reached are fixed now: what follows them is queued at those times.
    for (const v of this.lehraVoices) if (v.endAt < until) v.committed = true;
    for (const s of strokes) this.play(s, now);
  }

  /** Queues the lehra notes that start in this matra (none if the lehra doesn't fit its theka). */
  private queueLehra(b: BeatEvent, now: number): void {
    const l = lehraById(this.config.lehra.id);
    const fits = l !== undefined && l.matras === b.theka.matras.length;
    if (b.theka !== this.lehraTheka) {
      // The theka switch is heard from this matra, a sam: the melody stops here, after the notes
      // due before it (the end of the matra before) are scheduled, and starts again from its own
      // beginning if it fits the new theka. A note held across the switch is cut.
      if (this.lehraTheka) {
        this.playLehra(b.time, now);
        this.dropLehra(b.time);
      }
      this.lehraTheka = b.theka;
    }
    if (!fits || this.config.lehra.volume <= 0) return;
    for (const note of notesInMatra(l, b.matra)) this.lehraPending.push({ beat: b, note });
  }

  /**
   * Schedules the queued lehra notes that start before `until`. They are timed by beat position
   * on the sequencer's clock, as the strokes are, so a tempo change moves them with the theka.
   */
  private playLehra(until: number, now: number): void {
    const seq = this.sequencer;
    if (!seq) return;
    let kept = 0;
    for (const p of this.lehraPending) {
      const { beat: b, note: n } = p;
      const pos = b.position + n.start - b.matra;
      const start = seq.timeAt(pos);
      if (start < until) this.lehraNote(n.swara, n.octave, Math.max(start, now), pos + n.length);
      else this.lehraPending[kept++] = p;
    }
    this.lehraPending.length = kept;
  }

  /** When the release of a note starting at `time` and lasting until `until` begins. */
  private lehraEnd(time: number, until: number): number {
    return time + Math.max(LEHRA_ATTACK_S * 2, until - time - LEHRA_RELEASE_S * 0.5);
  }

  private lehraNote(swara: Swara, octave: number, time: number, endPos: number): void {
    const ctx = this.ctx!;
    if (!this.lehraTone || !this.sequencer) return;
    const hz = this.lehraHz(swara, octave);
    const gain = ctx.createGain();
    const endAt = this.sequencer.timeAt(endPos);
    const end = this.lehraEnd(time, endAt);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(1, time + LEHRA_ATTACK_S);
    gain.gain.setTargetAtTime(0, end, LEHRA_RELEASE_S / 3);
    gain.connect(this.lehraTone);
    const oscillators: OscillatorNode[] = [];
    const stopAt = end + LEHRA_RELEASE_S * 2;
    for (const [type, ratio, level] of LEHRA_PARTS) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz * ratio;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(gain);
      osc.start(time);
      osc.stop(stopAt);
      oscillators.push(osc);
    }
    this.lehraQueuedUntil = Math.max(this.lehraQueuedUntil, time);
    const voice: LehraVoice = { oscillators, gain, start: time, stopAt, swara, octave, end, endPos, endAt, committed: false };
    oscillators[0]!.onended = () => {
      gain.disconnect();
      this.lehraVoices.delete(voice);
    };
    this.lehraVoices.add(voice);
  }

  /** Stops the lehra from `when`: notes still to be scheduled are dropped, the rest silenced. */
  private dropLehra(when: number): void {
    this.lehraPending.length = 0;
    // Notes queued from `when` on never start, so they no longer hold back a tempo change.
    this.lehraQueuedUntil = Math.min(this.lehraQueuedUntil, when);
    this.stopLehra(when);
  }

  /**
   * After a tempo change: moves the end of each held note to where its beat position now falls,
   * so it ends with its matra. An end that scheduling has already reached keeps its time, as the
   * strokes and notes scheduled there do (the note after it is already queued to start then).
   * That covers every note in its release, which begins well within the lookahead.
   */
  private retimeLehra(now: number): void {
    const seq = this.sequencer;
    if (!seq) return;
    for (const v of this.lehraVoices) {
      if (v.endPos === null || v.committed) continue;
      v.endAt = seq.timeAt(v.endPos);
      const end = Math.max(now, this.lehraEnd(v.start, v.endAt));
      if (end === v.end) continue;
      // The release is the only envelope event at or after the old end, which is beyond `now`.
      v.gain.gain.cancelScheduledValues(v.end);
      v.gain.gain.setTargetAtTime(0, end, LEHRA_RELEASE_S / 3);
      v.end = end;
      v.stopAt = end + LEHRA_RELEASE_S * 2;
      for (const o of v.oscillators) o.stop(v.stopAt);
    }
  }

  /** Silences lehra notes from `when`: queued ones never start, sounding ones fade quickly. */
  private stopLehra(when: number): void {
    for (const v of this.lehraVoices) {
      // Cut: a later tempo change must not move its end past `when`.
      v.endPos = null;
      if (v.stopAt <= when) continue;
      v.gain.gain.cancelScheduledValues(when);
      if (v.start >= when) v.gain.gain.setValueAtTime(0, when);
      else v.gain.gain.setTargetAtTime(0, when, 0.03);
      const stop = v.start >= when ? when : when + 0.25;
      for (const o of v.oscillators) {
        try {
          o.stop(Math.max(stop, v.start));
        } catch {
          // Already stopped.
        }
      }
      v.stopAt = stop;
    }
  }

  private announceTempo(tempo: number, delay: number): void {
    const timer = setTimeout(() => {
      this.tempoTimers.delete(timer);
      // Listeners update the settings, which come straight back through `setConfig`.
      this.echoTempo = tempo;
      for (const l of this.tempoListeners) l(tempo);
      this.echoTempo = null;
    }, Math.max(0, delay * 1000));
    this.tempoTimers.add(timer);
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
    if (this.lehraGain) smoothSet(this.lehraGain.gain, volumeToGain(this.config.lehra.volume) * LEHRA_LEVEL, now);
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
