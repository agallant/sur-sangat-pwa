import type { Temperament } from './pitch';

/**
 * The twelve swaras of an octave and their ratios to Sa, in both temperaments.
 *
 * The just ratios are the common five-limit choices that tanpura players tune to by ear and that
 * textbooks of Hindustani theory list for the twelve swarasthanas. Real performance shades some
 * of them (komal Re in Bhairav sits lower, for instance), so they are a reference, not a rule.
 */
export type Swara = 'S' | 'r' | 'R' | 'g' | 'G' | 'm' | 'M' | 'P' | 'd' | 'D' | 'n' | 'N';

/** Swaras in order, lower case for komal (flat) and upper case M for tivra (sharp) Ma. */
export const SWARAS: readonly Swara[] = ['S', 'r', 'R', 'g', 'G', 'm', 'M', 'P', 'd', 'D', 'n', 'N'];

const JUST: Record<Swara, number> = {
  S: 1,
  r: 16 / 15,
  R: 9 / 8,
  g: 6 / 5,
  G: 5 / 4,
  m: 4 / 3,
  M: 45 / 32,
  P: 3 / 2,
  d: 8 / 5,
  D: 5 / 3,
  n: 9 / 5,
  N: 15 / 8,
};

/** Ratio of a swara to Sa in the middle octave. */
export function swaraRatio(swara: Swara, temperament: Temperament): number {
  return temperament === 'just' ? JUST[swara] : 2 ** (SWARAS.indexOf(swara) / 12);
}
