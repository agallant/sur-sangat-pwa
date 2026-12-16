/**
 * Offline synthesis of tabla strokes into mono sample buffers. Pure and deterministic (seeded), so
 * it runs in a worker, in tests, or on the main thread alike. Original synthesized sounds: no
 * recordings are used.
 *
 * How it models the drums:
 * - The dayan's loaded head (the black syahi) makes its first vibration modes nearly harmonic
 *   (about 1 : 2 : 3 : 4 : 5, as C. V. Raman showed), which is why it has a clear pitch. Each
 *   stroke excites those modes differently: "Na" on the rim lights up the upper harmonics, "Tin"
 *   on the open head brings out the fundamental, "Tun" on the syahi is almost pure fundamental.
 *   Higher modes are inharmonic and die quickly.
 * - Closed strokes ("Te", "Ra", "Ka") are damped by the hand: a short pitched thump and a slap.
 * - The bayan's "Ge" is a deep, slowly decaying boom whose pitch starts a little high (the head is
 *   stretched by the strike) and settles.
 * - Every stroke has a short noisy contact transient, low-passed to taste.
 *
 * Several variants of each stroke are rendered with different seeds and the player picks among
 * them, so repeated strokes never sound machine-identical. A recorded-sample renderer can replace
 * this one later through the `OfflineRenderer` seam.
 */

import type { BayanStroke, DayanStroke } from '../../music/tabla/bols';
import { rng } from '../tanpura/synth';

export type StrokeKind = DayanStroke | BayanStroke;

export interface StrokeRenderParams {
  stroke: StrokeKind;
  /** Pitch of the drum: the dayan's tuned note, or the bayan's open pitch. */
  hz: number;
  sampleRate: number;
  seed: number;
}

interface Mode {
  /** Frequency as a multiple of the drum's pitch. */
  ratio: number;
  amp: number;
  /** Decay time constant in seconds. */
  tau: number;
}

interface StrokeModel {
  modes: Mode[];
  /** Seconds of sound to render. */
  duration: number;
  /** Initial pitch excess in cents and how fast it settles. */
  glideCents: number;
  glideTau: number;
  /** Contact noise: level, low-pass cutoff (Hz), decay (s). */
  noise: number;
  noiseHz: number;
  noiseTau: number;
  /** Peak level of the finished buffer, which sets the balance between strokes. */
  peak: number;
}

// Inharmonic upper modes shared by the dayan's ringing strokes.
const DAYAN_UPPER: Mode[] = [
  { ratio: 6.27, amp: 0.12, tau: 0.05 },
  { ratio: 7.13, amp: 0.09, tau: 0.04 },
  { ratio: 8.48, amp: 0.06, tau: 0.03 },
  { ratio: 9.91, amp: 0.04, tau: 0.025 },
];

const MODELS: Record<StrokeKind, StrokeModel> = {
  na: {
    modes: [
      { ratio: 1, amp: 0.3, tau: 0.22 },
      { ratio: 2, amp: 0.9, tau: 0.5 },
      { ratio: 3, amp: 0.65, tau: 0.38 },
      { ratio: 4, amp: 0.45, tau: 0.26 },
      { ratio: 5, amp: 0.3, tau: 0.18 },
      ...DAYAN_UPPER,
    ],
    duration: 1.8,
    glideCents: 12,
    glideTau: 0.02,
    noise: 0.35,
    noiseHz: 6500,
    noiseTau: 0.004,
    peak: 0.8,
  },
  tin: {
    modes: [
      { ratio: 1, amp: 1, tau: 0.6 },
      { ratio: 2, amp: 0.5, tau: 0.42 },
      { ratio: 3, amp: 0.36, tau: 0.3 },
      { ratio: 4, amp: 0.22, tau: 0.22 },
      { ratio: 5, amp: 0.14, tau: 0.15 },
      ...DAYAN_UPPER.map((m) => ({ ...m, amp: m.amp * 0.6 })),
    ],
    duration: 2,
    glideCents: 15,
    glideTau: 0.025,
    noise: 0.22,
    noiseHz: 3500,
    noiseTau: 0.004,
    peak: 0.75,
  },
  tun: {
    modes: [
      { ratio: 1, amp: 1, tau: 0.95 },
      { ratio: 2, amp: 0.28, tau: 0.5 },
      { ratio: 3, amp: 0.12, tau: 0.32 },
      { ratio: 4, amp: 0.05, tau: 0.2 },
    ],
    duration: 2.6,
    glideCents: 20,
    glideTau: 0.03,
    noise: 0.15,
    noiseHz: 1800,
    noiseTau: 0.005,
    peak: 0.8,
  },
  te: {
    modes: [
      { ratio: 1, amp: 0.7, tau: 0.035 },
      { ratio: 1.9, amp: 0.45, tau: 0.028 },
      { ratio: 2.9, amp: 0.3, tau: 0.02 },
      { ratio: 4.2, amp: 0.18, tau: 0.014 },
    ],
    duration: 0.25,
    glideCents: 30,
    glideTau: 0.01,
    noise: 0.6,
    noiseHz: 2600,
    noiseTau: 0.012,
    peak: 0.62,
  },
  ra: {
    modes: [
      { ratio: 1, amp: 0.5, tau: 0.025 },
      { ratio: 2.1, amp: 0.4, tau: 0.02 },
      { ratio: 3.3, amp: 0.25, tau: 0.015 },
    ],
    duration: 0.2,
    glideCents: 20,
    glideTau: 0.008,
    noise: 0.55,
    noiseHz: 3800,
    noiseTau: 0.009,
    peak: 0.45,
  },
  ge: {
    modes: [
      { ratio: 1, amp: 1, tau: 0.75 },
      { ratio: 1.53, amp: 0.32, tau: 0.32 },
      { ratio: 2.01, amp: 0.26, tau: 0.35 },
      { ratio: 2.46, amp: 0.14, tau: 0.18 },
      { ratio: 3.13, amp: 0.08, tau: 0.12 },
    ],
    duration: 2.2,
    glideCents: 70,
    glideTau: 0.06,
    noise: 0.25,
    noiseHz: 900,
    noiseTau: 0.006,
    peak: 0.9,
  },
  ka: {
    modes: [
      { ratio: 1, amp: 0.55, tau: 0.03 },
      { ratio: 2.3, amp: 0.3, tau: 0.022 },
      { ratio: 3.7, amp: 0.15, tau: 0.015 },
    ],
    duration: 0.25,
    glideCents: 40,
    glideTau: 0.01,
    noise: 0.9,
    noiseHz: 1400,
    noiseTau: 0.02,
    peak: 0.6,
  },
};

const BLOCK = 64;

/** Seconds the stroke's buffer lasts. */
export function strokeDuration(stroke: StrokeKind): number {
  return MODELS[stroke].duration;
}

/** True for strokes whose drum keeps ringing (so the next stroke must damp it). */
export function isRinging(stroke: StrokeKind): boolean {
  return stroke === 'na' || stroke === 'tin' || stroke === 'tun' || stroke === 'ge';
}

/** Renders one stroke in one go (in the worker, and in tests). */
export function renderStroke(p: StrokeRenderParams): Float32Array {
  const steps = strokeSteps(p);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * The same render, pausing after each mode (a millisecond or two of work), so a main-thread
 * caller can yield to the page between them.
 */
export function* strokeSteps(p: StrokeRenderParams): Generator<void, Float32Array> {
  const model = MODELS[p.stroke];
  const sr = p.sampleRate;
  const n = Math.max(1, Math.floor(model.duration * sr));
  const out = new Float32Array(n);
  const rand = rng(p.seed);
  const vary = (x: number, amount: number) => x * (1 + (rand() * 2 - 1) * amount);
  const nyquist = sr * 0.45;

  const modes = model.modes
    .map((m) => ({
      // Harmonic modes keep their ratio (that is what gives the pitch); the others wander a bit.
      ratio: Number.isInteger(m.ratio) ? m.ratio * (1 + (rand() * 2 - 1) * 0.002) : vary(m.ratio, 0.02),
      amp: vary(m.amp, 0.12),
      tau: vary(m.tau, 0.1),
    }))
    .filter((m) => p.hz * m.ratio < nyquist);
  const glideCents = vary(model.glideCents, 0.3);
  const glideTau = model.glideTau;

  for (const m of modes) {
    const phase0 = rand() * 0.6; // strikes start near zero phase: a clean transient
    let s = Math.sin(phase0);
    let c = Math.cos(phase0);
    // Stop once the mode is 80 dB down.
    const life = Math.min(n, Math.ceil(m.tau * 9.2 * sr));
    for (let b = 0; b < life; b += BLOCK) {
      const len = Math.min(BLOCK, life - b);
      const tMid = (b + len / 2) / sr;
      const f = p.hz * m.ratio * 2 ** ((glideCents * Math.exp(-tMid / glideTau)) / 1200);
      const w = (2 * Math.PI * f) / sr;
      const cw = Math.cos(w);
      const sw = Math.sin(w);
      let g = m.amp * Math.exp(-b / sr / m.tau);
      const decay = Math.exp(-1 / sr / m.tau);
      for (let j = 0; j < len; j++) {
        out[b + j]! += s * g;
        const ns = s * cw + c * sw;
        c = c * cw - s * sw;
        s = ns;
        g *= decay;
      }
      const norm = 1 / Math.sqrt(s * s + c * c);
      s *= norm;
      c *= norm;
    }
    yield;
  }

  // Contact noise: decaying, one-pole low-passed white noise.
  const noiseLen = Math.min(n, Math.ceil(model.noiseTau * 9 * sr));
  const coef = Math.exp((-2 * Math.PI * Math.min(model.noiseHz, nyquist)) / sr);
  let lp = 0;
  const level = vary(model.noise, 0.15);
  for (let j = 0; j < noiseLen; j++) {
    lp = lp * coef + (rand() * 2 - 1) * (1 - coef);
    out[j]! += lp * level * 3 * Math.exp(-j / (model.noiseTau * sr));
  }

  // 1 ms attack so the very first sample is silent; 20 ms fade to exact silence at the end.
  const attack = Math.min(n, Math.max(1, Math.floor(0.001 * sr)));
  for (let j = 0; j < attack; j++) out[j]! *= j / attack;
  const release = Math.min(n, Math.floor(0.02 * sr));
  for (let j = 0; j < release; j++) out[n - 1 - j]! *= j / release;

  let peak = 0;
  for (let j = 0; j < n; j++) peak = Math.max(peak, Math.abs(out[j]!));
  if (peak > 0) {
    const k = model.peak / peak;
    for (let j = 0; j < n; j++) out[j]! *= k;
  }
  return out;
}
