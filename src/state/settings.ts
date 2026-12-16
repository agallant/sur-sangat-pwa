import { clamp } from '../utils/math';

/**
 * Everything about the studio that survives a restart. Stored as JSON (see store.ts); `sanitize`
 * turns anything read back (an older version, a hand-edited backup, garbage) into a valid value,
 * so the app never starts in a broken state. Later modules add their own sections here.
 */

export const SETTINGS_VERSION = 1;

export type LayoutPreference = 'auto' | 'compact' | 'studio';
export type MotionPreference = 'system' | 'reduce' | 'full';
export type LatencyPreference = 'interactive' | 'balanced' | 'playback';

export interface MixSettings {
  volume: number;
  muted: boolean;
}

export interface AppSettings {
  version: number;
  master: MixSettings;
  display: {
    layout: LayoutPreference;
    motion: MotionPreference;
  };
  audio: {
    /** Trades latency for robustness; "playback" survives busy phones best. */
    latency: LatencyPreference;
    /** Stop playing when the app goes to the background (default: keep playing). */
    pauseWhenHidden: boolean;
  };
}

export const DEFAULT_SETTINGS: AppSettings = {
  version: SETTINGS_VERSION,
  master: { volume: 80, muted: false },
  display: { layout: 'auto', motion: 'system' },
  audio: { latency: 'playback', pauseWhenHidden: false },
};

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function readNumber(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
}

export function readBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function readEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

export function readMix(v: unknown, fallback: MixSettings): MixSettings {
  const o = isObject(v) ? v : {};
  return {
    volume: readNumber(o.volume, fallback.volume, 0, 100),
    muted: readBool(o.muted, fallback.muted),
  };
}

export function section(v: unknown): Json {
  return isObject(v) ? v : {};
}

/** Returns a complete, valid settings object from any input, keeping every valid field. */
export function sanitizeSettings(input: unknown): AppSettings {
  const o = section(input);
  const d = DEFAULT_SETTINGS;
  const display = section(o.display);
  const audio = section(o.audio);
  return {
    version: SETTINGS_VERSION,
    master: readMix(o.master, d.master),
    display: {
      layout: readEnum(display.layout, ['auto', 'compact', 'studio'] as const, d.display.layout),
      motion: readEnum(display.motion, ['system', 'reduce', 'full'] as const, d.display.motion),
    },
    audio: {
      latency: readEnum(audio.latency, ['interactive', 'balanced', 'playback'] as const, d.audio.latency),
      pauseWhenHidden: readBool(audio.pauseWhenHidden, d.audio.pauseWhenHidden),
    },
  };
}
