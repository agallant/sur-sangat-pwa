import { FIRST_STRING_OPTIONS, STRING_COUNT, type FirstString } from './strings';
import { PRESET_PATTERNS, SPEED_MAX, SPEED_MIN, sanitizePattern, type PluckStep, type PluckStyle } from './pattern';

/** Everything that shapes the tanpura's sound and pattern (volume and mute live in the mixer). */
export interface TanpuraConfig {
  firstString: FirstString;
  style: PluckStyle;
  /** The user's own pattern, used when `style` is "custom". */
  customPattern: PluckStep[];
  /** Pluck speed in counts per minute. */
  speed: number;
  /** Level of each string, 0–100. */
  levels: number[];
  /** How long each pluck rings, 0–100. */
  sustain: number;
  /** −100 (warm, more bass) to +100 (bright, more treble). */
  tone: number;
  /** Strength of the jawari buzz, 0–100. */
  jawari: number;
}

export const DEFAULT_TANPURA: TanpuraConfig = {
  firstString: 'pa',
  style: 'hindustani',
  customPattern: PRESET_PATTERNS.hindustani.map((s) => ({ ...s })),
  speed: 72,
  levels: [80, 75, 75, 85],
  sustain: 70,
  tone: 0,
  jawari: 60,
};

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function sanitizeTanpura(input: unknown): TanpuraConfig {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_TANPURA;
  const levelsIn = Array.isArray(o.levels) ? o.levels : [];
  return {
    firstString: FIRST_STRING_OPTIONS.includes(o.firstString as FirstString) ? (o.firstString as FirstString) : d.firstString,
    style: o.style === 'hindustani' || o.style === 'carnatic' || o.style === 'custom' ? o.style : d.style,
    customPattern: sanitizePattern(o.customPattern, d.customPattern),
    speed: Math.round(num(o.speed, d.speed, SPEED_MIN, SPEED_MAX)),
    levels: Array.from({ length: STRING_COUNT }, (_, i) => num(levelsIn[i], d.levels[i]!, 0, 100)),
    sustain: num(o.sustain, d.sustain, 0, 100),
    tone: num(o.tone, d.tone, -100, 100),
    jawari: num(o.jawari, d.jawari, 0, 100),
  };
}

/** Seconds a pluck rings before it fades, for a sustain setting of 0–100. */
export function ringSeconds(sustain: number): number {
  return 1.5 + (Math.min(100, Math.max(0, sustain)) / 100) * 5.5;
}

/** Shelf gains in dB for the tone control: negative tone lifts bass, positive lifts treble. */
export function toneShelves(tone: number): { lowDb: number; highDb: number } {
  const t = Math.min(100, Math.max(-100, tone)) / 100;
  return { lowDb: -t * 6, highDb: t * 8 };
}
