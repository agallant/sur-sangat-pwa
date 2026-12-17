import { STRING_COUNT } from './strings';

/**
 * Pluck patterns. A pattern is a cycle of steps; each step plucks one string (or none) and then
 * lets it ring for a number of "counts". The count length comes from the pluck speed, so one
 * pattern works at any speed.
 *
 * The two built-in styles follow the reference instrument's description:
 * - Carnatic: a pause after Pa, and a cycle of six counts:  Pa – Sa Sa Sa(low) –
 * - Hindustani: no pause after Pa:                          Pa Sa Sa Sa(low) –
 *   (five counts: the low Sa is given the extra count to ring before the cycle repeats, as
 *   players usually do; the manual only says there is no pause after Pa).
 */

export type PluckStyle = 'hindustani' | 'carnatic' | 'custom';

export interface PluckStep {
  /** 0-based string number, or null for a rest. */
  string: number | null;
  /** How many counts until the next step (1–4). */
  counts: number;
}

export const STYLE_LABEL: Record<PluckStyle, string> = {
  hindustani: 'Hindustani',
  carnatic: 'Carnatic',
  custom: 'Custom',
};

export const PRESET_PATTERNS: Record<Exclude<PluckStyle, 'custom'>, readonly PluckStep[]> = {
  hindustani: [
    { string: 0, counts: 1 },
    { string: 1, counts: 1 },
    { string: 2, counts: 1 },
    { string: 3, counts: 2 },
  ],
  carnatic: [
    { string: 0, counts: 2 },
    { string: 1, counts: 1 },
    { string: 2, counts: 1 },
    { string: 3, counts: 2 },
  ],
};

export const MAX_STEPS = 8;
export const MAX_STEP_COUNTS = 4;
/** Pluck speed range, in counts per minute. */
export const SPEED_MIN = 20;
export const SPEED_MAX = 150;

export function patternFor(style: PluckStyle, custom: readonly PluckStep[]): readonly PluckStep[] {
  return style === 'custom' ? custom : PRESET_PATTERNS[style];
}

export function cycleCounts(pattern: readonly PluckStep[]): number {
  return pattern.reduce((sum, s) => sum + s.counts, 0);
}

/** Seconds per count at a speed in counts per minute. */
export function countSeconds(countsPerMinute: number): number {
  return 60 / Math.min(SPEED_MAX, Math.max(SPEED_MIN, countsPerMinute));
}

/** Makes any input a playable pattern: 1–8 steps, valid strings, 1–4 counts each. */
export function sanitizePattern(input: unknown, fallback: readonly PluckStep[] = PRESET_PATTERNS.hindustani): PluckStep[] {
  if (!Array.isArray(input)) return fallback.map((s) => ({ ...s }));
  const steps: PluckStep[] = [];
  for (const raw of input.slice(0, MAX_STEPS)) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const string =
      typeof r.string === 'number' && Number.isInteger(r.string) && r.string >= 0 && r.string < STRING_COUNT
        ? r.string
        : null;
    const counts =
      typeof r.counts === 'number' && Number.isFinite(r.counts)
        ? Math.min(MAX_STEP_COUNTS, Math.max(1, Math.round(r.counts)))
        : 1;
    steps.push({ string, counts });
  }
  // A pattern needs at least one plucked string, or it is silence.
  if (steps.length === 0 || steps.every((s) => s.string === null)) return fallback.map((s) => ({ ...s }));
  return steps;
}

export interface PluckEvent {
  time: number;
  string: number;
  /** Position of the step in the pattern. */
  step: number;
}

/**
 * Walks a pattern along the audio clock. Pure: it never touches Web Audio, so it can be tested
 * on its own. `advance(until)` returns every pluck due before `until`, in order. Speed and pattern
 * changes apply from the next step, without restarting the cycle.
 */
export class PluckSequencer {
  private stepIndex = 0;
  private nextTime: number;

  constructor(
    private pattern: readonly PluckStep[],
    private countsPerMinute: number,
    startTime: number,
  ) {
    this.nextTime = startTime;
  }

  get position(): { step: number; time: number } {
    return { step: this.stepIndex, time: this.nextTime };
  }

  setPattern(pattern: readonly PluckStep[]): void {
    this.pattern = pattern;
    if (this.stepIndex >= pattern.length) this.stepIndex = 0;
  }

  setSpeed(countsPerMinute: number): void {
    this.countsPerMinute = countsPerMinute;
  }

  /** Restarts the cycle at `time` (after an interruption). */
  reset(time: number): void {
    this.stepIndex = 0;
    this.nextTime = time;
  }

  advance(until: number): PluckEvent[] {
    const out: PluckEvent[] = [];
    // Guard against a pathological loop if the clock jumped far ahead.
    let guard = 0;
    while (this.nextTime < until && guard++ < 256) {
      const step = this.pattern[this.stepIndex]!;
      if (step.string !== null) out.push({ time: this.nextTime, string: step.string, step: this.stepIndex });
      this.nextTime += step.counts * countSeconds(this.countsPerMinute);
      this.stepIndex = (this.stepIndex + 1) % this.pattern.length;
    }
    return out;
  }
}
