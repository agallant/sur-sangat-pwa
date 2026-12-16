/**
 * Pitch maths for the shared tonic (Sa). The selectable range follows the reference instrument:
 * C of the lower octave up to F# of the higher one (C3–F#4, 19 semitones), which covers the
 * usual male and female vocal tonics and most instruments.
 */

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** MIDI number of the lowest selectable tonic (C3). */
export const TONIC_MIN_MIDI = 48;
/** MIDI number of the highest selectable tonic (F#4). */
export const TONIC_MAX_MIDI = 66;
export const FINE_TUNE_LIMIT_CENTS = 50;
export const DEFAULT_REFERENCE_A4 = 440;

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
