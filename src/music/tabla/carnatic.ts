/**
 * Carnatic talas, built from their angas (the parts of the cycle), as in the Suladi sapta tala
 * system and the chapu talas:
 *
 * - **Laghu** (`I` and its jati count, e.g. `I4`): a clap, then finger counts from the little
 *   finger: I4 is clap, 1, 2, 3 (four aksharas).
 * - **Drutam** (`O`): a clap and a wave of the hand (two aksharas).
 * - **Anudrutam** (`U`): a single clap (one akshara).
 * - **Chapu** groups (`C3`, `C2`): a clap on the first akshara and counts on the rest; chapu talas
 *   are counted in groups rather than with the sapta tala gestures.
 *
 * Carnatic music has no fixed theka: the mridangam player improvises within the tala. So the
 * patterns that go with these talas spell each anga with the standard counting syllables
 * (Ta Ki Ta for three, Ta Ka Dhi Mi or Tha Dhi Thom Nam for four, Ta Dhi Ki Na Thom for five,
 * Ta Ki Ta Ta Ka Dhi Mi for seven) and are labelled practice patterns. docs/TAALS.md lists them.
 */

/** What the hand does on an akshara: clap, a finger count (1 = little finger), or a wave. */
export type Kriya = { kind: 'clap' } | { kind: 'finger'; n: number } | { kind: 'wave' } | { kind: 'count'; n: number };

export type AngaKind = 'laghu' | 'drutam' | 'anudrutam' | 'chapu';

export interface Anga {
  kind: AngaKind;
  /** Aksharas (beats) in this anga. */
  aksharas: number;
}

export class AngaError extends Error {}

/** Parses an anga list such as "I4 O O" or "C3 C2 C2". */
export function parseAngas(spec: string): Anga[] {
  const parts = spec.trim().split(/\s+/);
  if (parts.length === 0 || parts[0] === '') throw new AngaError('A tala needs at least one anga.');
  return parts.map((p) => {
    if (p === 'O') return { kind: 'drutam', aksharas: 2 };
    if (p === 'U') return { kind: 'anudrutam', aksharas: 1 };
    const m = /^([IC])([1-9])$/.exec(p);
    if (!m) throw new AngaError(`"${p}" is not an anga (I3–I9, O, U, or C1–C9).`);
    return { kind: m[1] === 'I' ? 'laghu' : 'chapu', aksharas: Number(m[2]) };
  });
}

/** The gesture for each akshara of the tala, in order. */
export function kriyas(angas: readonly Anga[]): Kriya[] {
  const out: Kriya[] = [];
  for (const a of angas) {
    out.push({ kind: 'clap' });
    for (let i = 1; i < a.aksharas; i++) {
      if (a.kind === 'drutam') out.push({ kind: 'wave' });
      else if (a.kind === 'laghu') out.push({ kind: 'finger', n: i });
      else out.push({ kind: 'count', n: i + 1 });
    }
  }
  return out;
}

const FINGERS = ['little finger', 'ring finger', 'middle finger', 'index finger', 'thumb', 'little finger', 'ring finger', 'middle finger'];

/** Short visible label for a kriya, and its spoken form. */
export function kriyaLabel(k: Kriya): { short: string; spoken: string } {
  switch (k.kind) {
    case 'clap':
      return { short: '✋', spoken: 'clap' };
    case 'wave':
      return { short: '↺', spoken: 'wave' };
    case 'finger':
      return { short: String(k.n), spoken: FINGERS[k.n - 1] ?? `finger ${k.n}` };
    case 'count':
      return { short: '·', spoken: `count ${k.n}` };
  }
}

export function angaName(a: Anga): string {
  switch (a.kind) {
    case 'laghu':
      return `Laghu (${a.aksharas})`;
    case 'drutam':
      return 'Drutam';
    case 'anudrutam':
      return 'Anudrutam';
    case 'chapu':
      return `Group of ${a.aksharas}`;
  }
}

/** Vibhag markers for a tala: sam, then the angas numbered. */
export function angaMarkers(angas: readonly Anga[]): string[] {
  return angas.map((_, i) => (i === 0 ? 'X' : String(i + 1)));
}
