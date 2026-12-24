/**
 * The four tanpura strings and how they are tuned against Sa.
 *
 * Standard layout (Hindustani and Carnatic alike), plucked in this order:
 *   1. the "first string": Pa of the lower octave by default, or Ma, Ni, or silent ("off")
 *   2. Sa (middle octave)  ┐ the "jodi" pair, tuned in unison
 *   3. Sa (middle octave)  ┘
 *   4. Sa of the lower octave (kharaj)
 *
 * Tanpuras are tuned by ear to pure (just) intervals, so by default the ratios here are just:
 * Pa 3:2, Ma 4:3, Ni 15:8, each taken an octave down. Equal temperament is offered for playing
 * with a harmonium or keyboard.
 */

import { swaraRatio } from '../tuning/intervals';
import type { Temperament } from '../tuning/pitch';

export type FirstString = 'pa' | 'ma' | 'ni' | 'off';
export const FIRST_STRING_OPTIONS: readonly FirstString[] = ['pa', 'ma', 'ni', 'off'];

export const FIRST_STRING_LABEL: Record<FirstString, string> = {
  pa: 'Pa',
  ma: 'Ma',
  ni: 'Ni',
  off: 'Off',
};

const FIRST_STRING_SWARA = { pa: 'P', ma: 'm', ni: 'N' } as const;

/** Ratio to middle-octave Sa for the first string: its swara, an octave down. */
export function firstStringRatio(first: Exclude<FirstString, 'off'>, temperament: Temperament = 'just'): number {
  return swaraRatio(FIRST_STRING_SWARA[first], temperament) / 2;
}

export const STRING_COUNT = 4;

export interface StringTuning {
  /** 0-based string number (0 is the first string). */
  index: number;
  label: string;
  /** Frequency in Hz, or null for a string that is turned off. */
  hz: number | null;
}

/** Frequencies of the four strings for a given Sa. */
export function tuneStrings(saHz: number, first: FirstString, temperament: Temperament = 'just'): StringTuning[] {
  return [
    {
      index: 0,
      label: first === 'off' ? 'Off' : `${FIRST_STRING_LABEL[first]} (low)`,
      hz: first === 'off' ? null : saHz * firstStringRatio(first, temperament),
    },
    { index: 1, label: 'Sa', hz: saHz },
    { index: 2, label: 'Sa', hz: saHz },
    { index: 3, label: 'Sa (low)', hz: saHz / 2 },
  ];
}
