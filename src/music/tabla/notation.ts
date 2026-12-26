/**
 * Theka notation, as it is usually written in Bhatkhande-style books, in plain text:
 *
 *   Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha
 *
 * - `|` separates vibhags (sections). Each vibhag gets a marker: X (sam), 0 (khali) or a tali
 *   number, given separately (see `ThekaSpec.markers`).
 * - Whitespace separates matras (beats).
 * - A matra holding several bols is written as one word: `DhaGe` (two strokes in the matra),
 *   `TiRaKiTa` (four). A capital letter starts each bol; `-` may also join them (`S-Dha`).
 * - `S` or `-` is a rest (an avagraha: the previous stroke rings on).
 * - A bol may end in `^` (accented) or `_` (soft): `Dha^`, `Ge_`.
 */

import { isKnownBol, normalizeBol, type Tradition } from './bols';

export type VibhagMarker = 'X' | '0' | `${number}`;

export type Emphasis = 'accent' | 'normal' | 'soft';

/** One sound (or rest) within a matra. */
export interface NotatedBol {
  /** Canonical bol name ("Dha", "Ti", ...), or null for a rest. */
  bol: string | null;
  emphasis: Emphasis;
}

export interface Matra {
  /** The strokes played in this matra, evenly dividing it. At least one (possibly a rest). */
  bols: NotatedBol[];
}

export interface Vibhag {
  marker: VibhagMarker;
  matras: Matra[];
}

/**
 * A variation on the end of the cycle, as a player varies the approach to sam: its matras replace
 * the last ones of the theka on every `every`-th cycle (2: cycles 2, 4, 6…).
 */
export interface Ending {
  matras: Matra[];
  every: number;
}

export const ENDING_EVERY_CHOICES = [1, 2, 4, 8] as const;

export interface ParsedTheka {
  /** The optional ending variation. */
  ending?: Ending;
  vibhags: Vibhag[];
  /** All matras in order (the vibhags flattened). */
  matras: Matra[];
  /** Index of the first matra of each vibhag. */
  vibhagStarts: number[];
  /** Whose syllables these are: tabla bols, or mridangam sollukattu. */
  tradition: Tradition;
}

export class NotationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotationError';
  }
}

/** Most bols a single matra may hold (32 is a fast tihai's worth). */
export const MAX_BOLS_PER_MATRA = 16;
export const MAX_MATRAS = 128;

const MARKER_RE = /^(X|0|[1-9][0-9]?)$/;

export function isVibhagMarker(v: unknown): v is VibhagMarker {
  return typeof v === 'string' && MARKER_RE.test(v);
}

/** Splits one matra word ("TiRaKiTa", "S-Dha", "Dha^") into its bols. */
export function parseMatra(word: string, tradition: Tradition = 'hindustani'): Matra {
  const bols: NotatedBol[] = [];
  for (const part of word.split('-')) {
    if (part === '') {
      // A lone "-" (or "--") is a rest per dash.
      bols.push({ bol: null, emphasis: 'normal' });
      continue;
    }
    // Split before each capital letter: "TiRaKiTa" -> Ti Ra Ki Ta. Markers stay with their bol.
    const pieces = part.match(/[A-Z][a-z]*[\^_]?|[a-z]+[\^_]?|[\^_]/g);
    if (!pieces || pieces.join('') !== part) throw new NotationError(`Can't read "${word}"`);
    for (const piece of pieces) {
      const mark = piece.endsWith('^') ? 'accent' : piece.endsWith('_') ? 'soft' : 'normal';
      const name = mark === 'normal' ? piece : piece.slice(0, -1);
      if (name === '') throw new NotationError(`"${word}" has an accent mark with no bol`);
      if (name === 'S' || name === 's') {
        bols.push({ bol: null, emphasis: 'normal' });
        continue;
      }
      if (!isKnownBol(name, tradition)) throw new NotationError(`Unknown ${tradition === 'carnatic' ? 'syllable' : 'bol'} "${name}" in "${word}"`);
      bols.push({ bol: normalizeBol(name, tradition), emphasis: mark });
    }
  }
  // "-" alone splits into two empty parts; count it as one rest.
  if (word.replace(/-/g, '') === '') return { bols: [{ bol: null, emphasis: 'normal' }] };
  if (bols.length > MAX_BOLS_PER_MATRA) throw new NotationError(`Too many bols in one matra: "${word}"`);
  return { bols };
}

/**
 * Parses a theka. `markers` gives the marker of each vibhag, in order (X for sam, 0 for khali,
 * numbers for talis). Throws NotationError with a readable message on any problem.
 */
export function parseTheka(notation: string, markers: readonly string[], tradition: Tradition = 'hindustani'): ParsedTheka {
  const sections = notation.split('|').map((s) => s.trim());
  if (sections.some((s) => s === '')) throw new NotationError('Every vibhag needs at least one matra');
  if (sections.length !== markers.length) {
    throw new NotationError(`${sections.length} vibhags but ${markers.length} markers`);
  }
  const vibhags: Vibhag[] = sections.map((s, i) => {
    const marker = markers[i]!;
    if (!isVibhagMarker(marker)) throw new NotationError(`"${marker}" isn't a vibhag marker (X, 0 or a number)`);
    return { marker, matras: s.split(/\s+/).map((w) => parseMatra(w, tradition)) };
  });
  // Sam is always the first matra. It is marked X, or 0 where sam falls on a khali (Rupak).
  if (vibhags[0]!.marker !== 'X' && vibhags[0]!.marker !== '0') throw new NotationError('The first vibhag must be sam (X, or 0 when sam is khali)');
  if (vibhags.slice(1).some((v) => v.marker === 'X')) throw new NotationError('Only the first vibhag can be sam (X)');
  const matras = vibhags.flatMap((v) => v.matras);
  if (matras.length > MAX_MATRAS) throw new NotationError(`At most ${MAX_MATRAS} matras`);
  if (matras.every((m) => m.bols.every((b) => b.bol === null))) throw new NotationError('The theka has no strokes');
  const vibhagStarts: number[] = [];
  let at = 0;
  for (const v of vibhags) {
    vibhagStarts.push(at);
    at += v.matras.length;
  }
  return { vibhags, matras, vibhagStarts, tradition };
}

/** Writes a parsed theka back as notation (canonical spelling). */
export function formatTheka(theka: ParsedTheka): string {
  return theka.vibhags
    .map((v) =>
      v.matras
        .map((m) => {
          const words = m.bols.map((b) => (b.bol === null ? 'S' : b.bol + (b.emphasis === 'accent' ? '^' : b.emphasis === 'soft' ? '_' : '')));
          // Rests inside a multi-bol matra need the dash so "S" doesn't merge into the next bol.
          return words.length > 1 && words.includes('S') ? words.join('-') : words.join('');
        })
        .join(' '),
    )
    .join(' | ');
}

/**
 * Parses an ending variation for a theka of `cycleLength` matras: matras as in a theka ("|" is
 * allowed and ignored), no more than the cycle holds. Throws NotationError with a readable message.
 */
export function parseEnding(notation: string, every: number, cycleLength: number): Ending {
  const words = notation.split(/[\s|]+/).filter((w) => w !== '');
  if (words.length === 0) throw new NotationError('The ending needs at least one matra');
  if (words.length > cycleLength) throw new NotationError(`The ending has ${words.length} matras but the cycle only ${cycleLength}`);
  if (!(ENDING_EVERY_CHOICES as readonly number[]).includes(every)) throw new NotationError('The ending plays every 1, 2, 4 or 8 cycles');
  const matras = words.map((w) => parseMatra(w));
  if (matras.every((m) => m.bols.every((b) => b.bol === null))) throw new NotationError('The ending has no strokes');
  return { matras, every };
}

/** Writes an ending back as notation. */
export function formatEnding(ending: Ending): string {
  return formatTheka({ vibhags: [{ marker: 'X', matras: ending.matras }], matras: ending.matras, vibhagStarts: [0], tradition: 'hindustani' });
}
