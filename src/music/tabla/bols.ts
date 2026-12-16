/**
 * How each bol (spoken tabla syllable) is played: which stroke on the dayan (right, treble drum)
 * and which on the bayan (left, bass drum). Bols are a spoken language, so the same syllable can
 * mean different strokes depending on its neighbours; `resolveStrokes` applies the common rules.
 *
 * Dayan strokes:
 * - `na`  — "Na/Ta": index finger on the rim (kinar), ringing, bright.
 * - `tin` — "Tin/Dhin/Di": open stroke on the maidan near the syahi, ringing, the tuned pitch.
 * - `tun` — "Tu/Tun": open stroke on the syahi with the fingers lifted, deep, long ringing.
 * - `te`  — "Te/Ti/Ta" in fast phrases: flat closed stroke on the syahi, short.
 * - `ra`  — "Ra/Re": lighter closed stroke, the second of a Ti-Ra pair.
 * Bayan strokes:
 * - `ge`  — "Ge/Ga/Ghe": open, resonant bass with a small pitch settle.
 * - `ka`  — "Ka/Ki/Ke/Kat": flat closed slap, no resonance.
 */

export type DayanStroke = 'na' | 'tin' | 'tun' | 'te' | 'ra';
export type BayanStroke = 'ge' | 'ka';

export const DAYAN_STROKES: readonly DayanStroke[] = ['na', 'tin', 'tun', 'te', 'ra'];
export const BAYAN_STROKES: readonly BayanStroke[] = ['ge', 'ka'];

export interface StrokePair {
  dayan: DayanStroke | null;
  bayan: BayanStroke | null;
}

/** Canonical bol spellings and their default strokes. */
const BOLS: Record<string, StrokePair> = {
  Dha: { dayan: 'na', bayan: 'ge' },
  Dhin: { dayan: 'tin', bayan: 'ge' },
  Dhi: { dayan: 'tin', bayan: 'ge' },
  Din: { dayan: 'tin', bayan: 'ge' },
  Dhet: { dayan: 'te', bayan: 'ge' },
  Ta: { dayan: 'na', bayan: null },
  Na: { dayan: 'na', bayan: null },
  Tin: { dayan: 'tin', bayan: null },
  Ti: { dayan: 'tin', bayan: null },
  Di: { dayan: 'tin', bayan: null },
  Tu: { dayan: 'tun', bayan: null },
  Tun: { dayan: 'tun', bayan: null },
  Te: { dayan: 'te', bayan: null },
  Tet: { dayan: 'te', bayan: null },
  Ra: { dayan: 'ra', bayan: null },
  Re: { dayan: 'ra', bayan: null },
  Ki: { dayan: null, bayan: 'ka' },
  Ke: { dayan: null, bayan: 'ka' },
  Ka: { dayan: null, bayan: 'ka' },
  Kat: { dayan: null, bayan: 'ka' },
  Ge: { dayan: null, bayan: 'ge' },
  Ga: { dayan: null, bayan: 'ge' },
  Ghe: { dayan: null, bayan: 'ge' },
};

const BY_LOWER = new Map(Object.keys(BOLS).map((k) => [k.toLowerCase(), k]));

/** Every bol the notation understands, in canonical spelling. */
export const KNOWN_BOLS: readonly string[] = Object.keys(BOLS);

export function isKnownBol(name: string): boolean {
  return BY_LOWER.has(name.toLowerCase());
}

/** Canonical spelling ("dhin" -> "Dhin"). Assumes `isKnownBol(name)`. */
export function normalizeBol(name: string): string {
  return BY_LOWER.get(name.toLowerCase()) ?? name;
}

const CLOSED_BEFORE = new Set(['Ra', 'Ta', 'Ka', 'Ki', 'Te']);
const CLOSED_AFTER = new Set(['Ki', 'Ka', 'Ti', 'Ra', 'Te']);

/**
 * Strokes for the bol at `index` among the bols of one matra (rests as null). Applies the rules
 * of fast phrases: in "TiRaKiTa", "TiTa", "KiTa" and "KaTa", "Ti" and "Ta" are closed strokes,
 * not the open "Tin" and rim "Na" they are on their own.
 */
export function resolveStrokes(bols: readonly (string | null)[], index: number): StrokePair {
  const bol = bols[index];
  if (bol === null || bol === undefined) return { dayan: null, bayan: null };
  const base = BOLS[bol];
  if (!base) return { dayan: null, bayan: null };
  const next = bols[index + 1] ?? null;
  const prev = index > 0 ? (bols[index - 1] ?? null) : null;
  if (bol === 'Ti' && next !== null && CLOSED_BEFORE.has(next)) return { dayan: 'te', bayan: null };
  if (bol === 'Ta' && prev !== null && CLOSED_AFTER.has(prev)) return { dayan: 'te', bayan: null };
  return base;
}
