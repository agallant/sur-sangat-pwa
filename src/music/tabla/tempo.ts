/**
 * Tempo and laya. Tempo is counted in matras per minute (one matra = one beat, so this is also
 * BPM), from 10 to 600 as on the reference device.
 *
 * Laya (the speed class) is a matter of convention, not physics, and teachers draw the lines
 * differently, so the thresholds are settings. The defaults:
 *
 * | Laya          | Matras/min  | Pulses per matra |
 * | ------------- | ----------- | ---------------- |
 * | Ati Vilambit  | below 30    | 8                |
 * | Vilambit      | 30 – 69     | 4                |
 * | Madhya        | 70 – 159    | 2                |
 * | Drut          | 160 and up  | 1                |
 *
 * "Pulses per matra" is how many times the beat light flashes per matra, which subdivides slow
 * beats so they can be followed (the reference device does the same: 8, 4, 2 and 1).
 */

export const TEMPO_MIN = 10;
export const TEMPO_MAX = 600;
export const TEMPO_FINE_STEP = 1;
export const TEMPO_COARSE_STEP = 10;
/** Quick-pick tempos, one or two per laya. */
export const TEMPO_PRESETS: readonly number[] = [20, 40, 60, 80, 100, 120, 160, 240, 320, 480];

export type Laya = 'ati-vilambit' | 'vilambit' | 'madhya' | 'drut';

export const LAYAS: readonly Laya[] = ['ati-vilambit', 'vilambit', 'madhya', 'drut'];

export const LAYA_LABELS: Record<Laya, string> = {
  'ati-vilambit': 'Ati Vilambit',
  vilambit: 'Vilambit',
  madhya: 'Madhya',
  drut: 'Drut',
};

export const LAYA_PULSES: Record<Laya, number> = {
  'ati-vilambit': 8,
  vilambit: 4,
  madhya: 2,
  drut: 1,
};

/** The lowest tempo of Vilambit, Madhya and Drut, in that order. */
export type LayaThresholds = [number, number, number];

export const DEFAULT_LAYA_THRESHOLDS: LayaThresholds = [30, 70, 160];

export function clampTempo(v: number): number {
  if (!Number.isFinite(v)) return 80;
  return Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(v)));
}

export function layaFor(tempo: number, thresholds: LayaThresholds = DEFAULT_LAYA_THRESHOLDS): Laya {
  const [vil, mad, drut] = thresholds;
  if (tempo >= drut) return 'drut';
  if (tempo >= mad) return 'madhya';
  if (tempo >= vil) return 'vilambit';
  return 'ati-vilambit';
}

/** The tempo range of a laya, for display. `max` is null for the open-ended Drut. */
export function layaRange(laya: Laya, thresholds: LayaThresholds = DEFAULT_LAYA_THRESHOLDS): { min: number; max: number | null } {
  const bounds = [TEMPO_MIN, ...thresholds];
  const i = LAYAS.indexOf(laya);
  const next = bounds[i + 1];
  return { min: bounds[i]!, max: next === undefined ? null : next - 1 };
}

/**
 * Valid thresholds from anything: whole numbers inside the tempo range, strictly increasing.
 * Falls back to the defaults if the input can't be made valid.
 */
export function sanitizeLayaThresholds(input: unknown): LayaThresholds {
  if (!Array.isArray(input) || input.length !== 3) return [...DEFAULT_LAYA_THRESHOLDS];
  const v = input.map((x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : NaN));
  if (v.some((x) => Number.isNaN(x) || x <= TEMPO_MIN || x > TEMPO_MAX)) return [...DEFAULT_LAYA_THRESHOLDS];
  if (!(v[0]! < v[1]! && v[1]! < v[2]!)) return [...DEFAULT_LAYA_THRESHOLDS];
  return [v[0]!, v[1]!, v[2]!];
}

export function secondsPerMatra(tempo: number): number {
  return 60 / tempo;
}

/** Taps further apart than this start a new count. */
export const TAP_RESET_S = 2.5;
const TAP_WINDOW = 6;

/**
 * Tempo from tap times in seconds, oldest first: the average of the last few intervals, or null
 * until there are two taps. A pause longer than `TAP_RESET_S` starts counting again.
 */
export function tapTempo(times: readonly number[]): number | null {
  let start = times.length - 1;
  while (start > 0 && times[start]! - times[start - 1]! <= TAP_RESET_S && times.length - start < TAP_WINDOW) start--;
  const taps = times.slice(start);
  if (taps.length < 2) return null;
  const span = taps[taps.length - 1]! - taps[0]!;
  if (!(span > 0)) return null;
  return clampTempo((60 * (taps.length - 1)) / span);
}

/** Gradual tempo increase (or decrease) for riyaz: `step` every `every` cycles up to `target`. */
export interface RampSettings {
  on: boolean;
  step: number;
  every: number;
  target: number;
}

export const RAMP_STEP_MAX = 20;
export const RAMP_EVERY_MAX = 16;
export const DEFAULT_RAMP: RampSettings = { on: false, step: 5, every: 4, target: 240 };

export function sanitizeRamp(input: unknown): RampSettings {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_RAMP;
  const int = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
  return {
    on: typeof o.on === 'boolean' ? o.on : d.on,
    step: int(o.step, d.step, 1, RAMP_STEP_MAX),
    every: int(o.every, d.every, 1, RAMP_EVERY_MAX),
    target: int(o.target, d.target, TEMPO_MIN, TEMPO_MAX),
  };
}

/** Matras of count-in before sam when the tabla starts. */
export const COUNT_IN_CHOICES: readonly number[] = [0, 2, 4, 8];
