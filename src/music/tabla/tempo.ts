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
