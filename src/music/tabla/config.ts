import { saHz, type Tuning } from '../tuning/pitch';
import { swaraRatio } from '../tuning/intervals';
import { DEFAULT_THEKA_ID } from './catalog';
import { lehraById } from '../lehra/lehra';
import { COUNT_IN_CHOICES, DEFAULT_LAYA_THRESHOLDS, DEFAULT_RAMP, clampTempo, sanitizeLayaThresholds, sanitizeRamp, type LayaThresholds, type RampSettings } from './tempo';

/** Everything that shapes the tabla's playing (instrument volume and mute live in the mixer). */
export interface TablaConfig {
  /** Theka to play: a catalog id ("t00") or, later, a user theka's id. */
  thekaId: string;
  /** Matras per minute, 10–600. */
  tempo: number;
  /** Dayan (right drum) level, 0–100. */
  dayan: number;
  /** Bayan (left drum) level, 0–100. */
  bayan: number;
  /** Bayan tuning relative to its default, in semitones (−7 to +7). */
  bayanTune: number;
  /** How far the bayan's "Ge" glides up as the hand presses the head, 0 (none) to 100. */
  bayanGlide: number;
  /** Teep: the tabla an octave higher, for low tonics (up to F#3; always on below C3). */
  teep: boolean;
  /** Natural variation in level, timing and pitch, 0 (machine-exact) to 100. */
  variation: number;
  /** Lowest tempo of Vilambit, Madhya and Drut. */
  layaThresholds: LayaThresholds;
  /** Show the bols of each matra under the beat display. */
  showBols: boolean;
  /** Gradual tempo change while playing (riyaz). */
  ramp: RampSettings;
  /** Matras counted in (light dayan strokes) before sam when the tabla starts; 0 for none. */
  countIn: number;
  /** Lehra played with the tabla ("off" for none) and its level, 0–100. */
  lehra: { id: string; volume: number };
}

export const DEFAULT_TABLA: TablaConfig = {
  thekaId: DEFAULT_THEKA_ID,
  tempo: 120,
  dayan: 85,
  bayan: 80,
  bayanTune: 0,
  bayanGlide: 30,
  teep: true,
  variation: 40,
  layaThresholds: [...DEFAULT_LAYA_THRESHOLDS],
  showBols: true,
  ramp: { ...DEFAULT_RAMP },
  countIn: 0,
  lehra: { id: 'off', volume: 60 },
};

export const BAYAN_TUNE_LIMIT = 7;
/** The "Ge" glide at full setting, in cents: a whole tone, a typical wrist press. */
export const BAYAN_GLIDE_MAX_CENTS = 200;

/** Cents the "Ge" glides up for a glide setting of 0–100. */
export function bayanBendCents(glide: number): number {
  return (Math.min(100, Math.max(0, glide)) / 100) * BAYAN_GLIDE_MAX_CENTS;
}

/** Teep is offered for tonics up to F#3, as on the reference device; above it, it is ignored. */
export const TEEP_MAX_MIDI = 54;
/** Below C3 a dayan can't be tuned to Sa itself, so it always plays an octave up. */
export const TEEP_FORCED_BELOW_MIDI = 48;

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

/**
 * A valid config from anything. `knownTheka` decides whether a theka id exists (an unknown id
 * falls back to the default theka).
 */
export function sanitizeTabla(input: unknown, knownTheka: (id: string) => boolean): TablaConfig {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_TABLA;
  return {
    thekaId: typeof o.thekaId === 'string' && knownTheka(o.thekaId) ? o.thekaId : d.thekaId,
    tempo: typeof o.tempo === 'number' && Number.isFinite(o.tempo) ? clampTempo(o.tempo) : d.tempo,
    dayan: num(o.dayan, d.dayan, 0, 100),
    bayan: num(o.bayan, d.bayan, 0, 100),
    bayanTune: Math.round(num(o.bayanTune, d.bayanTune, -BAYAN_TUNE_LIMIT, BAYAN_TUNE_LIMIT)),
    bayanGlide: Math.round(num(o.bayanGlide, d.bayanGlide, 0, 100)),
    teep: typeof o.teep === 'boolean' ? o.teep : d.teep,
    variation: num(o.variation, d.variation, 0, 100),
    layaThresholds: sanitizeLayaThresholds(o.layaThresholds),
    showBols: typeof o.showBols === 'boolean' ? o.showBols : d.showBols,
    ramp: sanitizeRamp(o.ramp),
    countIn: COUNT_IN_CHOICES.includes(o.countIn as number) ? (o.countIn as number) : d.countIn,
    lehra: sanitizeLehra(o.lehra),
  };
}

function sanitizeLehra(input: unknown): TablaConfig['lehra'] {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  return {
    id: typeof o.id === 'string' && lehraById(o.id) ? o.id : 'off',
    volume: num(o.volume, DEFAULT_TABLA.lehra.volume, 0, 100),
  };
}

export function teepAvailable(tonicMidi: number): boolean {
  return tonicMidi <= TEEP_MAX_MIDI;
}

/** Whether the dayan plays an octave up for this tonic and teep setting. */
export function teepActive(tonicMidi: number, teep: boolean): boolean {
  return tonicMidi < TEEP_FORCED_BELOW_MIDI || (teep && teepAvailable(tonicMidi));
}

/**
 * The drums' pitches for a tuning. The dayan is tuned to Sa: at the tonic itself, or an octave up
 * with teep (offered for low tonics, where the tabla would otherwise sound very deep, and always
 * used below C3). The bayan is tuned near the dayan's Pa, folded into the bass register
 * (70–140 Hz), then by `bayanTune`.
 */
export function tablaPitch(tuning: Tuning, teep: boolean, bayanTune: number): { dayanHz: number; bayanHz: number } {
  const sa = saHz(tuning);
  const dayanHz = teepActive(tuning.tonic, teep) ? sa * 2 : sa;
  let bayanHz = dayanHz * swaraRatio('P', tuning.temperament);
  while (bayanHz >= 140) bayanHz /= 2;
  while (bayanHz < 70) bayanHz *= 2;
  return { dayanHz, bayanHz: bayanHz * 2 ** (bayanTune / 12) };
}
