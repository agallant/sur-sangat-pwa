/**
 * Turns a theka and a tempo into timed strokes: the rhythm engine, free of any audio or UI code so
 * it can be tested on its own.
 *
 * Every stroke time is computed from an anchor (a time and a position in the cycle) by
 * multiplication, never by adding up intervals, so there is no rounding drift however long it
 * plays. A tempo change moves the anchor to the current position and carries on from there: the
 * beat never jumps or restarts. A theka change waits for the next matra and starts the new theka
 * from its sam.
 *
 * A tempo ramp (riyaz practice: "+5 every 4 cycles up to 240") is applied here too, at sam
 * exactly, by moving the anchor to the sam's beat position, so the step lands on the beat with
 * the same precision as every stroke.
 */

import { resolveStrokes, type BayanStroke, type DayanStroke } from './bols';
import type { Emphasis, Matra, ParsedTheka, VibhagMarker } from './notation';
import { clampTempo } from './tempo';

export interface StrokeEvent {
  time: number;
  /** Matra within the cycle (0 = sam). */
  matra: number;
  /** Which bol of the matra (0 = on the beat). */
  sub: number;
  cycle: number;
  bol: string;
  dayan: DayanStroke | null;
  bayan: BayanStroke | null;
  /** 0–1, before natural variation. */
  velocity: number;
}

export interface BeatEvent {
  time: number;
  matra: number;
  cycle: number;
  /** The marker if this matra starts a vibhag (X, 0, tali number), else null. */
  marker: VibhagMarker | null;
  /**
   * Seconds from this matra's start to the next. A tempo change during the matra updates it, so
   * a display that divides by it stays in step with the strokes.
   */
  duration: number;
  /** The theka this matra belongs to, so a display can follow a switch when it becomes audible. */
  theka: ParsedTheka;
  /** Bols of the matra, for display (rests as "S"). */
  bols: string[];
  /** Tempo this matra starts at (a ramp changes it at sam). */
  tempo: number;
  /** Global beat count at this matra's start, for `TaalSequencer.timeAt`. */
  position: number;
  /** True when this matra is from the theka's ending variation. */
  varied: boolean;
}

/** Gradual tempo change: `step` matras/min every `everyCycles` cycles until `target`. */
export interface TempoRamp {
  step: number;
  everyCycles: number;
  target: number;
}

export interface SequencerOutput {
  strokes: StrokeEvent[];
  beats: BeatEvent[];
}

/** Relative level of each kind of stroke; sam is played a little stronger, fillers softer. */
const LEVEL = {
  base: 0.78,
  sam: 1,
  vibhag: 0.86,
  filler: 0.8,
  accent: 1.22,
  soft: 0.55,
} as const;

const EMPHASIS: Record<Emphasis, number> = { accent: LEVEL.accent, normal: 1, soft: LEVEL.soft };

export class TaalSequencer {
  private theka: ParsedTheka;
  private pending: ParsedTheka | null = null;
  private tempo: number;
  /** Anchor: at `anchorTime` the sequence was at fractional beat `anchorBeat`. */
  private anchorTime: number;
  private anchorBeat = 0;
  /**
   * Earlier anchors, oldest first, for positions before the latest tempo change. Kept while a
   * position the caller may still ask about (any after the last matra handed out) needs them.
   */
  private readonly history: { time: number; beat: number; tempo: number }[] = [];
  /** Next slot to schedule: global beat count, matra within the cycle, bol within the matra. */
  private beat = 0;
  private matra = 0;
  private sub = 0;
  private cycle = 0;
  private lastTime: number;
  /** The most recent matra start handed out, and its global beat index. */
  private lastBeat: BeatEvent | null = null;
  private lastBeatIndex = 0;
  private ramp: TempoRamp | null = null;
  /** Cycles completed since the ramp was set or last stepped. */
  private rampCycles = 0;
  /** A new cycle's sam is next and the ramp hasn't seen it yet. */
  private samDue = false;

  constructor(theka: ParsedTheka, tempo: number, startTime: number) {
    this.theka = theka;
    this.tempo = clampTempo(tempo);
    this.anchorTime = startTime;
    this.lastTime = startTime;
  }

  get currentTempo(): number {
    return this.tempo;
  }

  get currentTheka(): ParsedTheka {
    return this.theka;
  }

  /** Time of a (fractional) global beat position at the current tempo. */
  private timeOf(position: number): number {
    return this.anchorTime + ((position - this.anchorBeat) * 60) / this.tempo;
  }

  /**
   * Time of a (fractional) global beat position, with the same clock the strokes use: a position
   * before the last tempo change keeps the tempo it had then, a later one moves with the change.
   */
  timeAt(position: number): number {
    if (position >= this.anchorBeat) return this.timeOf(position);
    let i = this.history.length - 1;
    while (i > 0 && this.history[i]!.beat > position) i--;
    const a = this.history[i];
    return a ? a.time + ((position - a.beat) * 60) / a.tempo : this.timeOf(position);
  }

  /** Moves the anchor to `beat` at `time`, from where `tempo` applies. */
  private reanchor(time: number, beat: number, tempo: number): void {
    this.history.push({ time: this.anchorTime, beat: this.anchorBeat, tempo: this.tempo });
    this.anchorTime = time;
    this.anchorBeat = beat;
    this.tempo = tempo;
  }

  /** Fractional global beat position at `time`, at the current tempo. */
  private positionAt(time: number): number {
    return this.anchorBeat + ((time - this.anchorTime) * this.tempo) / 60;
  }

  /** Changes the tempo from `now` on (strokes already scheduled keep their times). */
  setTempo(tempo: number, now: number): void {
    const next = clampTempo(tempo);
    const t = Math.max(now, this.lastTime);
    // A change set to start later (after a note the caller had queued) that hasn't started by
    // `t` is replaced: back to the clock in force before it, so no beat position is rewound.
    let undone = false;
    while (t < this.anchorTime && this.history.length > 0) {
      const a = this.history.pop()!;
      this.anchorTime = a.time;
      this.anchorBeat = a.beat;
      this.tempo = a.tempo;
      undone = true;
    }
    if (next === this.tempo && !undone) return;
    if (next !== this.tempo) this.reanchor(t, this.positionAt(t), next);
    // The matra in progress now ends at a different time: keep its duration true to that.
    const last = this.lastBeat;
    if (last && last.time + last.duration > t) {
      last.duration = Math.max(1e-6, this.timeOf(this.lastBeatIndex + 1) - last.time);
    }
  }

  /** Starts, changes or stops (null) a gradual tempo change. Counting starts afresh. */
  setRamp(ramp: TempoRamp | null): void {
    this.ramp = ramp && ramp.step > 0 && ramp.everyCycles >= 1 ? { ...ramp, target: clampTempo(ramp.target) } : null;
    this.rampCycles = 0;
  }

  /** True while a ramp is set and its target isn't reached. */
  get ramping(): boolean {
    return this.ramp !== null && this.ramp.target !== this.tempo;
  }

  /** At a sam: counts the cycle and steps the tempo when the ramp is due, from this beat on. */
  private rampAtSam(): void {
    const r = this.ramp;
    if (!r) return;
    this.rampCycles += 1;
    if (this.rampCycles < r.everyCycles || r.target === this.tempo) return;
    this.rampCycles = 0;
    const next = r.target > this.tempo ? Math.min(r.target, this.tempo + r.step) : Math.max(r.target, this.tempo - r.step);
    this.reanchor(this.timeOf(this.beat), this.beat, next);
  }

  /** Switches theka at the next matra that hasn't been scheduled, starting from its sam. */
  setTheka(theka: ParsedTheka): void {
    // Back to the theka that is playing: forget any switch still waiting for its matra.
    this.pending = theka === this.theka ? null : theka;
  }

  /** Starts again from sam at `time`. */
  reset(time: number): void {
    if (this.pending) {
      this.theka = this.pending;
      this.pending = null;
    }
    this.anchorTime = time;
    this.anchorBeat = 0;
    this.history.length = 0;
    this.beat = 0;
    this.matra = 0;
    this.sub = 0;
    this.cycle = 0;
    this.lastTime = time;
    this.lastBeat = null;
    this.lastBeatIndex = 0;
    this.samDue = false;
  }

  /** Everything due before `until`, in order. */
  advance(until: number): SequencerOutput {
    const strokes: StrokeEvent[] = [];
    const beats: BeatEvent[] = [];
    // Anchors that ended before the last matra handed out can no longer be asked about.
    const h = this.history;
    let drop = 0;
    while (drop < h.length && (h[drop + 1]?.beat ?? this.anchorBeat) <= this.lastBeatIndex) drop++;
    h.splice(0, drop);
    for (;;) {
      if (this.sub === 0 && this.pending) {
        this.theka = this.pending;
        this.pending = null;
        // Matra 0 here means the cycle just wrapped, which already counted this new cycle.
        if (this.matra !== 0) {
          this.cycle += 1;
          this.samDue = true;
        }
        this.matra = 0;
      }
      if (this.samDue) {
        // Only once the sam is due before `until`, so a later call doesn't step twice.
        if (this.timeOf(this.beat) >= until) break;
        this.samDue = false;
        this.rampAtSam();
      }
      const ending = this.endingAt(this.matra, this.cycle);
      const m = ending ?? this.theka.matras[this.matra]!;
      const n = m.bols.length;
      const time = this.timeOf(this.beat + this.sub / n);
      if (time >= until) break;
      this.lastTime = time;

      if (this.sub === 0) {
        const vibhag = this.theka.vibhagStarts.indexOf(this.matra);
        const beat: BeatEvent = {
          time,
          matra: this.matra,
          cycle: this.cycle,
          marker: vibhag >= 0 ? this.theka.vibhags[vibhag]!.marker : null,
          duration: 60 / this.tempo,
          bols: m.bols.map((b) => b.bol ?? 'S'),
          theka: this.theka,
          tempo: this.tempo,
          position: this.beat,
          varied: ending !== null,
        };
        beats.push(beat);
        this.lastBeat = beat;
        this.lastBeatIndex = this.beat;
      }

      const notated = m.bols[this.sub]!;
      if (notated.bol !== null) {
        const names = m.bols.map((b) => b.bol);
        const { dayan, bayan } = resolveStrokes(names, this.sub, this.theka.tradition);
        strokes.push({
          time,
          matra: this.matra,
          sub: this.sub,
          cycle: this.cycle,
          bol: notated.bol,
          dayan,
          bayan,
          velocity: this.velocity(this.matra, this.sub, notated.emphasis),
        });
      }

      this.sub += 1;
      if (this.sub >= n) {
        this.sub = 0;
        this.beat += 1;
        this.matra += 1;
        if (this.matra >= this.theka.matras.length) {
          this.matra = 0;
          this.cycle += 1;
          this.samDue = true;
        }
      }
    }
    return { strokes, beats };
  }

  /** The ending's matra in place of the theka's, on the cycles it plays; else null. */
  private endingAt(matra: number, cycle: number): Matra | null {
    const ending = this.theka.ending;
    if (!ending || (cycle + 1) % ending.every !== 0) return null;
    const from = this.theka.matras.length - ending.matras.length;
    return matra >= from ? ending.matras[matra - from]! : null;
  }

  private velocity(matra: number, sub: number, emphasis: Emphasis): number {
    let v: number = LEVEL.base;
    if (sub > 0) v *= LEVEL.filler;
    else if (matra === 0) v = LEVEL.sam;
    else if (this.theka.vibhagStarts.includes(matra)) v = LEVEL.vibhag;
    return Math.min(1, v * EMPHASIS[emphasis]);
  }
}
