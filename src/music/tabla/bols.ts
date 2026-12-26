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

/**
 * Mridangam strokes (Carnatic talas), on the same two "drums": the right head (valanthalai) in
 * place of the dayan and the left head (thoppi) in place of the bayan.
 * - `nam`   — "Nam/Na/Mi": index finger on the rim while the ring finger rests on the black spot;
 *             a bright, ringing tone at the tuned pitch.
 * - `din`   — "Dhi/Dhin": open stroke across the black spot; the fundamental rings.
 * - `chapu` — "Chapu": little finger flicks the edge; a high, long-ringing overtone.
 * - `ki`    — "Tha/Ta/Ki": fingers stay on the head; short and closed.
 * - `thom`  — "Thom": open palm on the left head; a dull, deep boom with no glide.
 * - `tha`   — "Ka" on the left head: a closed slap.
 */
export type MridangamRightStroke = 'nam' | 'din' | 'chapu' | 'ki';
export type MridangamLeftStroke = 'thom' | 'tha';

export type DayanStroke = 'na' | 'tin' | 'tun' | 'te' | 'ra' | MridangamRightStroke;
export type BayanStroke = 'ge' | 'ka' | MridangamLeftStroke;

/** Hindustani thekas play on the tabla; Carnatic talas on the mridangam. */
export type Tradition = 'hindustani' | 'carnatic';
export const TRADITIONS: readonly Tradition[] = ['hindustani', 'carnatic'];

export const DAYAN_STROKES: readonly DayanStroke[] = ['na', 'tin', 'tun', 'te', 'ra'];
export const BAYAN_STROKES: readonly BayanStroke[] = ['ge', 'ka'];
export const MRIDANGAM_RIGHT_STROKES: readonly MridangamRightStroke[] = ['nam', 'din', 'chapu', 'ki'];
export const MRIDANGAM_LEFT_STROKES: readonly MridangamLeftStroke[] = ['thom', 'tha'];

/** The strokes each tradition's drum plays, right head then left. */
export function strokesOf(tradition: Tradition): { dayan: readonly DayanStroke[]; bayan: readonly BayanStroke[] } {
  return tradition === 'carnatic'
    ? { dayan: MRIDANGAM_RIGHT_STROKES, bayan: MRIDANGAM_LEFT_STROKES }
    : { dayan: DAYAN_STROKES, bayan: BAYAN_STROKES };
}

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

/**
 * Mridangam syllables (sollukattu) and their strokes. These are the syllables of the basic
 * lessons ("Tha Dhi Thom Nam") and of the jati counts ("Ta Ki Ta", "Ta Ka Dhi Mi",
 * "Ta Dhi Ki Na Thom"); as with tabla bols, players differ in the details.
 */
const SOLLU: Record<string, StrokePair> = {
  Tha: { dayan: 'ki', bayan: null },
  Ta: { dayan: 'ki', bayan: null },
  Ki: { dayan: 'ki', bayan: null },
  Dhi: { dayan: 'din', bayan: null },
  Dhin: { dayan: 'din', bayan: null },
  Nam: { dayan: 'nam', bayan: null },
  Na: { dayan: 'nam', bayan: null },
  Mi: { dayan: 'nam', bayan: null },
  Chapu: { dayan: 'chapu', bayan: null },
  Thom: { dayan: null, bayan: 'thom' },
  Ka: { dayan: null, bayan: 'tha' },
  Dheem: { dayan: 'din', bayan: 'thom' },
  Jham: { dayan: 'nam', bayan: 'thom' },
};

const TABLES: Record<Tradition, Record<string, StrokePair>> = { hindustani: BOLS, carnatic: SOLLU };
const BY_LOWER: Record<Tradition, Map<string, string>> = {
  hindustani: new Map(Object.keys(BOLS).map((k) => [k.toLowerCase(), k])),
  carnatic: new Map(Object.keys(SOLLU).map((k) => [k.toLowerCase(), k])),
};

/** Every bol the notation understands, in canonical spelling. */
export const KNOWN_BOLS: readonly string[] = Object.keys(BOLS);
/** Every mridangam syllable the notation understands. */
export const KNOWN_SOLLU: readonly string[] = Object.keys(SOLLU);

export function isKnownBol(name: string, tradition: Tradition = 'hindustani'): boolean {
  return BY_LOWER[tradition].has(name.toLowerCase());
}

/** Canonical spelling ("dhin" -> "Dhin"). Assumes `isKnownBol(name)`. */
export function normalizeBol(name: string, tradition: Tradition = 'hindustani'): string {
  return BY_LOWER[tradition].get(name.toLowerCase()) ?? name;
}

const CLOSED_BEFORE = new Set(['Ra', 'Ta', 'Ka', 'Ki', 'Te']);
const CLOSED_AFTER = new Set(['Ki', 'Ka', 'Ti', 'Ra', 'Te']);

/**
 * Strokes for the bol at `index` among the bols of one matra (rests as null). Applies the rules
 * of fast phrases: in "TiRaKiTa", "TiTa", "KiTa" and "KaTa", "Ti" and "Ta" are closed strokes,
 * not the open "Tin" and rim "Na" they are on their own.
 */
export function resolveStrokes(bols: readonly (string | null)[], index: number, tradition: Tradition = 'hindustani'): StrokePair {
  const bol = bols[index];
  if (bol === null || bol === undefined) return { dayan: null, bayan: null };
  const base = TABLES[tradition][bol];
  if (!base) return { dayan: null, bayan: null };
  if (tradition === 'carnatic') return base;
  const next = bols[index + 1] ?? null;
  const prev = index > 0 ? (bols[index - 1] ?? null) : null;
  if (bol === 'Ti' && next !== null && CLOSED_BEFORE.has(next)) return { dayan: 'te', bayan: null };
  if (bol === 'Ta' && prev !== null && CLOSED_AFTER.has(prev)) return { dayan: 'te', bayan: null };
  return base;
}
