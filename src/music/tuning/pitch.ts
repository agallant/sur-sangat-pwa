/**
 * Pitch maths for the shared tonic (Sa). The selectable range runs from A2 to B4 (27 semitones):
 * wider than the usual C3–F#4 of hardware tanpuras, so deep male voices, bass instruments and
 * high female voices or flutes all find their Sa.
 */

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** MIDI number of the lowest selectable tonic (A2). */
export const TONIC_MIN_MIDI = 45;
/** MIDI number of the highest selectable tonic (B4). */
export const TONIC_MAX_MIDI = 71;
export const FINE_TUNE_LIMIT_CENTS = 50;
export const DEFAULT_REFERENCE_A4 = 440;
/** Concert pitch range: 415 Hz (baroque pitch) to 466 Hz, enough for harmoniums tuned sharp or flat. */
export const REFERENCE_A4_MIN = 415;
export const REFERENCE_A4_MAX = 466;

/**
 * How the intervals above Sa are tuned. "just" uses the pure ratios a tanpura is tuned to by
 * ear (Pa 3:2, Ma 4:3); "equal" uses equal temperament, to sit with a harmonium or keyboard.
 */
export type Temperament = 'just' | 'equal';
export const TEMPERAMENTS: readonly Temperament[] = ['just', 'equal'];

/** Everything that decides the frequency of Sa and of the notes tuned against it. */
export interface Tuning {
  /** MIDI note of Sa. */
  tonic: number;
  /** Fine tuning in cents, ±50. */
  cents: number;
  /** Frequency of A4 in Hz that the note names refer to. */
  referenceA4: number;
  temperament: Temperament;
}

export function clampReferenceA4(hz: number): number {
  if (!Number.isFinite(hz)) return DEFAULT_REFERENCE_A4;
  return Math.min(REFERENCE_A4_MAX, Math.max(REFERENCE_A4_MIN, Math.round(hz)));
}

export function midiToHz(midi: number, a4 = DEFAULT_REFERENCE_A4): number {
  return a4 * 2 ** ((midi - 69) / 12);
}

export function centsToRatio(cents: number): number {
  return 2 ** (cents / 1200);
}

export function ratioToCents(ratio: number): number {
  return 1200 * Math.log2(ratio);
}

/** Frequency of Sa for a tonic note, fine-tuned by `cents`. */
export function tonicHz(midi: number, cents = 0, a4 = DEFAULT_REFERENCE_A4): number {
  return midiToHz(midi, a4) * centsToRatio(cents);
}

/** Frequency of Sa for a tuning. */
export function saHz(t: Pick<Tuning, 'tonic' | 'cents' | 'referenceA4'>): number {
  return tonicHz(t.tonic, t.cents, t.referenceA4);
}

export function noteName(midi: number): string {
  return NOTE_NAMES[((midi % 12) + 12) % 12]!;
}

/** "C3", "F#4": scientific pitch notation. */
export function noteLabel(midi: number): string {
  return `${noteName(midi)}${Math.floor(midi / 12) - 1}`;
}

/** Every selectable tonic, low to high. */
export function tonicChoices(): number[] {
  const out: number[] = [];
  for (let m = TONIC_MIN_MIDI; m <= TONIC_MAX_MIDI; m++) out.push(m);
  return out;
}

export function clampTonic(midi: number): number {
  if (!Number.isFinite(midi)) return 49;
  return Math.min(TONIC_MAX_MIDI, Math.max(TONIC_MIN_MIDI, Math.round(midi)));
}

/** Pitch shown in the UI: "C#4 · 277.2 Hz", with cents when fine-tuned. */
export function describePitch(midi: number, cents: number, a4 = DEFAULT_REFERENCE_A4): string {
  const hz = tonicHz(midi, cents, a4);
  const c = Math.round(cents);
  const centsText = c === 0 ? '' : ` ${c > 0 ? '+' : '−'}${Math.abs(c)}¢`;
  return `${noteLabel(midi)}${centsText} · ${hz.toFixed(1)} Hz`;
}
