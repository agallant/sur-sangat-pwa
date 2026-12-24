import type { Swara } from '../tuning/intervals';

/**
 * Lehras (nagmas): a short melody repeated every cycle, so a tabla player practising solo keeps
 * the cycle and lands on sam. The melody resolves into sam each time.
 *
 * Every lehra here is an original practice melody written for SurSangat, on the scale of the raga
 * named. None is a transcription of a traditional or recorded lehra, and the app labels them that
 * way. Each fits one cycle length; a theka of another length has no lehra rather than a forced one.
 *
 * Notation: one token per matra, separated by spaces ("|" between vibhags is ignored). A token is
 * a swara, "-" to hold the previous note, or several swaras joined by "," that split the matra
 * equally. Swaras use lower case for komal, "M" for tivra Ma; "." after a swara is the lower
 * octave, "'" the upper.
 */

export interface LehraNote {
  swara: Swara;
  /** −1 lower octave, 0 middle, 1 upper. */
  octave: number;
  /** Position in the cycle, in matras from sam. */
  start: number;
  /** Length in matras (holds included). */
  length: number;
}

export interface Lehra {
  id: string;
  name: string;
  raga: string;
  matras: number;
  notation: string;
  notes: LehraNote[];
}

export class LehraError extends Error {}

const SWARA_RE = /^([SrRgGmMPdDnN])([.']?)$/;

export function parseLehra(notation: string): { matras: number; notes: LehraNote[] } {
  const tokens = notation.split(/\s+/).filter((t) => t !== '' && t !== '|');
  if (tokens.length === 0) throw new LehraError('A lehra needs at least one matra.');
  const notes: LehraNote[] = [];
  tokens.forEach((token, matra) => {
    if (token === '-') {
      const last = notes[notes.length - 1];
      if (!last) throw new LehraError('A lehra cannot start with a hold.');
      last.length += 1;
      return;
    }
    const parts = token.split(',');
    parts.forEach((p, i) => {
      const m = SWARA_RE.exec(p);
      if (!m) throw new LehraError(`"${p}" in matra ${matra + 1} is not a swara.`);
      notes.push({
        swara: m[1] as Swara,
        octave: m[2] === '.' ? -1 : m[2] === "'" ? 1 : 0,
        start: matra + i / parts.length,
        length: 1 / parts.length,
      });
    });
  });
  return { matras: tokens.length, notes };
}

const SPECS: Omit<Lehra, 'matras' | 'notes'>[] = [
  { id: 'l16-yaman', name: 'Yaman · 16', raga: 'Yaman', notation: 'S G R,G M | G R S N.,R | G M D N | D M,G R N.,R' },
  { id: 'l16-bhupali', name: 'Bhupali · 16', raga: 'Bhupali', notation: 'S R G - | P G R S | D. S R G | P,D P G R' },
  { id: 'l16-bhairav', name: 'Bhairav · 16', raga: 'Bhairav', notation: 'S r G m | P - d P | m G r S | N. S r,G r' },
  { id: 'l14-yaman', name: 'Yaman · 14', raga: 'Yaman', notation: 'S - N. | R G M G | R - S | N. R G R' },
  { id: 'l12-yaman', name: 'Yaman · 12', raga: 'Yaman', notation: 'S N.,R | G M | G R | G M,D | N D | M G,R' },
  { id: 'l12-bhupali', name: 'Bhupali · 12', raga: 'Bhupali', notation: 'S R | G P | D P | G R | S D. | S,R G,R' },
  { id: 'l10-yaman', name: 'Yaman · 10', raga: 'Yaman', notation: 'S N. | R G M | G R | N.,R G R' },
  { id: 'l10-bhupali', name: 'Bhupali · 10', raga: 'Bhupali', notation: 'S R | G P G | R S | D. S,R G,R' },
  { id: 'l8-bhupali', name: 'Bhupali · 8', raga: 'Bhupali', notation: 'S R G P | D P G R' },
  { id: 'l8-yaman', name: 'Yaman · 8', raga: 'Yaman', notation: 'S N.,R G M | D,N D M G,R' },
  { id: 'l7-yaman', name: 'Yaman · 7', raga: 'Yaman', notation: 'S N.,R G | M G | R N.,R' },
  { id: 'l7-bhupali', name: 'Bhupali · 7', raga: 'Bhupali', notation: 'S R G | P G | R,S D.,R' },
  { id: 'l6-bhupali', name: 'Bhupali · 6', raga: 'Bhupali', notation: 'S R G | P G R' },
  { id: 'l6-yaman', name: 'Yaman · 6', raga: 'Yaman', notation: 'S G M | G R N.,R' },
];

export const LEHRAS: readonly Lehra[] = SPECS.map((s) => ({ ...s, ...parseLehra(s.notation) }));

export function lehraById(id: string): Lehra | undefined {
  return LEHRAS.find((l) => l.id === id);
}

/** Lehras that fit a cycle of `matras`. */
export function lehrasFor(matras: number): Lehra[] {
  return LEHRAS.filter((l) => l.matras === matras);
}

/** Notes that start within matra `matra` (0 = sam) of the cycle, in order. */
export function notesInMatra(lehra: Lehra, matra: number): LehraNote[] {
  return lehra.notes.filter((n) => n.start >= matra && n.start < matra + 1);
}

/**
 * Octave shift for the melody so its Sa sits between F3 and F4 (174–349 Hz), where a harmonium
 * or sarangi lehra usually lies, whatever the tonic.
 */
export function lehraSaHz(saHz: number): number {
  let hz = saHz;
  while (hz < 174) hz *= 2;
  while (hz >= 349) hz /= 2;
  return hz;
}
