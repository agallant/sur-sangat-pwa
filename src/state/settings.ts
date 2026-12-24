import { PEDAL_ACTIONS, type PedalMapping } from '../app/shortcuts';
import { thekaById } from '../music/tabla/catalog';
import { DEFAULT_TABLA, sanitizeTabla, type TablaConfig } from '../music/tabla/config';
import { DEFAULT_TANPURA, sanitizeTanpura, type TanpuraConfig } from '../music/tanpura/config';
import { FINE_TUNE_LIMIT_CENTS, clampTonic } from '../music/tuning/pitch';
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

export interface PitchSettings {
  /** MIDI note of Sa, C3 (48) to F#4 (66). */
  tonic: number;
  /** Fine tuning in cents, ±50. */
  cents: number;
}

export interface AppSettings {
  version: number;
  master: MixSettings;
  /** Shared by every instrument, as on the reference device. */
  pitch: PitchSettings;
  tanpura: TanpuraConfig & { mix: MixSettings };
  tabla: TablaConfig & { mix: MixSettings };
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
  /** A Bluetooth page-turner foot pedal. */
  pedal: PedalMapping;
  practice: {
    /** Minutes to practise per session; 0 for no goal. */
    goalMinutes: number;
  };
}

export const GOAL_MAX_MINUTES = 180;

export const DEFAULT_SETTINGS: AppSettings = {
  version: SETTINGS_VERSION,
  master: { volume: 80, muted: false },
  // C#3 (138.6 Hz): a common tonic for male voices. Female voices usually sit around G#3–A#3.
  pitch: { tonic: 49, cents: 0 },
  tanpura: { ...DEFAULT_TANPURA, mix: { volume: 75, muted: false } },
  tabla: { ...DEFAULT_TABLA, mix: { volume: 85, muted: false } },
  display: { layout: 'auto', motion: 'system' },
  audio: { latency: 'playback', pauseWhenHidden: false },
  pedal: { on: false, left: 'play-pause', right: 'toggle-tabla' },
  practice: { goalMinutes: 0 },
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

const builtInTheka = (id: string) => thekaById(id) !== undefined;

/**
 * Returns a complete, valid settings object from any input, keeping every valid field.
 * `knownTheka` decides which theka ids exist (built-in ones by default; the store adds the
 * player's own).
 */
export function sanitizeSettings(input: unknown, knownTheka: (id: string) => boolean = builtInTheka): AppSettings {
  const o = section(input);
  const d = DEFAULT_SETTINGS;
  const display = section(o.display);
  const audio = section(o.audio);
  return {
    version: SETTINGS_VERSION,
    master: readMix(o.master, d.master),
    pitch: {
      tonic: clampTonic(typeof section(o.pitch).tonic === 'number' ? (section(o.pitch).tonic as number) : d.pitch.tonic),
      cents: Math.round(readNumber(section(o.pitch).cents, d.pitch.cents, -FINE_TUNE_LIMIT_CENTS, FINE_TUNE_LIMIT_CENTS)),
    },
    tanpura: { ...sanitizeTanpura(o.tanpura), mix: readMix(section(o.tanpura).mix, d.tanpura.mix) },
    tabla: { ...sanitizeTabla(o.tabla, knownTheka), mix: readMix(section(o.tabla).mix, d.tabla.mix) },
    display: {
      layout: readEnum(display.layout, ['auto', 'compact', 'studio'] as const, d.display.layout),
      motion: readEnum(display.motion, ['system', 'reduce', 'full'] as const, d.display.motion),
    },
    audio: {
      latency: readEnum(audio.latency, ['interactive', 'balanced', 'playback'] as const, d.audio.latency),
      pauseWhenHidden: readBool(audio.pauseWhenHidden, d.audio.pauseWhenHidden),
    },
    pedal: {
      on: readBool(section(o.pedal).on, d.pedal.on),
      left: readEnum(section(o.pedal).left, PEDAL_ACTIONS, d.pedal.left),
      right: readEnum(section(o.pedal).right, PEDAL_ACTIONS, d.pedal.right),
    },
    practice: {
      goalMinutes: Math.round(readNumber(section(o.practice).goalMinutes, d.practice.goalMinutes, 0, GOAL_MAX_MINUTES)),
    },
  };
}
