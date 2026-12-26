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
 *   stretched by the strike) and settles, then rises as the heel of the hand presses into the
 *   head: the "ghe" glide (`bend`, in cents).
 * - A circular membrane's modes come in pairs that the syahi and uneven tension split by a hair,
 *   so each harmonic is rendered as two close partials. They beat slowly against each other: the
 *   shimmer of a ringing dayan.
 * - The finger touches the head for a moment: about half a millisecond for a sharp rim stroke,
 *   several for a soft stroke on the syahi. That contact acts as a low-pass on the modes (the
 *   spectrum of a raised-cosine pulse), so the same stroke stays as bright or soft at any pitch.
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
  /** Upward glide in cents after a "Ge" (the heel of the hand pressing the bayan's head). */
  bend?: number;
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
  /** How long the finger touches the head, in seconds (shapes the brightness). */
  contact: number;
  /** Split between the two partials of each harmonic, as a fraction of its frequency. */
  split: number;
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
    contact: 0.0006,
    split: 0.0025,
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
    contact: 0.0011,
    split: 0.002,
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
    contact: 0.0024,
    split: 0.0012,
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
    contact: 0.0014,
    split: 0,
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
    contact: 0.0011,
    split: 0,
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
    contact: 0.0035,
    split: 0.003,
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
    contact: 0.002,
    split: 0,
  },
  // Mridangam. The right head's black spot (soru) loads it like the tabla's syahi, so its first
  // modes are harmonic too; it is a little drier and woodier than the dayan, with a stronger
  // contact click from the jackfruit-wood shell. The left head is loaded with wet paste on the
  // inside: a dull, quickly fading boom with no pitch glide.
  nam: {
    modes: [
      { ratio: 1, amp: 0.4, tau: 0.2 },
      { ratio: 2, amp: 0.85, tau: 0.42 },
      { ratio: 3, amp: 0.7, tau: 0.34 },
      { ratio: 4, amp: 0.4, tau: 0.22 },
      { ratio: 5, amp: 0.22, tau: 0.14 },
      ...DAYAN_UPPER.map((m) => ({ ...m, amp: m.amp * 1.2, tau: m.tau * 0.8 })),
    ],
    duration: 1.5,
    glideCents: 8,
    glideTau: 0.015,
    noise: 0.45,
    noiseHz: 5200,
    noiseTau: 0.005,
    peak: 0.78,
    contact: 0.0009,
    split: 0.0015,
  },
  din: {
    modes: [
      { ratio: 1, amp: 1, tau: 0.5 },
      { ratio: 2, amp: 0.42, tau: 0.34 },
      { ratio: 3, amp: 0.3, tau: 0.24 },
      { ratio: 4, amp: 0.16, tau: 0.16 },
      { ratio: 5, amp: 0.08, tau: 0.1 },
      ...DAYAN_UPPER.map((m) => ({ ...m, amp: m.amp * 0.5 })),
    ],
    duration: 1.7,
    glideCents: 10,
    glideTau: 0.02,
    noise: 0.3,
    noiseHz: 3000,
    noiseTau: 0.005,
    peak: 0.74,
    contact: 0.0018,
    split: 0.002,
  },
  chapu: {
    modes: [
      { ratio: 1, amp: 0.25, tau: 0.3 },
      { ratio: 2, amp: 0.5, tau: 0.6 },
      { ratio: 3, amp: 0.95, tau: 0.85 },
      { ratio: 4, amp: 0.6, tau: 0.55 },
      { ratio: 5, amp: 0.35, tau: 0.35 },
      ...DAYAN_UPPER.map((m) => ({ ...m, amp: m.amp * 0.8 })),
    ],
    duration: 2.4,
    glideCents: 6,
    glideTau: 0.015,
    noise: 0.28,
    noiseHz: 7000,
    noiseTau: 0.003,
    peak: 0.7,
    contact: 0.0007,
    split: 0.0012,
  },
  ki: {
    modes: [
      { ratio: 1, amp: 0.6, tau: 0.03 },
      { ratio: 2, amp: 0.45, tau: 0.024 },
      { ratio: 3.1, amp: 0.3, tau: 0.016 },
      { ratio: 4.4, amp: 0.18, tau: 0.011 },
    ],
    duration: 0.22,
    glideCents: 25,
    glideTau: 0.008,
    noise: 0.7,
    noiseHz: 3400,
    noiseTau: 0.01,
    peak: 0.6,
    contact: 0.0012,
    split: 0,
  },
  thom: {
    modes: [
      { ratio: 1, amp: 1, tau: 0.32 },
      { ratio: 1.59, amp: 0.4, tau: 0.16 },
      { ratio: 2.14, amp: 0.26, tau: 0.11 },
      { ratio: 2.65, amp: 0.14, tau: 0.08 },
    ],
    duration: 1,
    glideCents: 15,
    glideTau: 0.04,
    noise: 0.4,
    noiseHz: 700,
    noiseTau: 0.012,
    peak: 0.92,
    contact: 0.005,
    split: 0,
  },
  tha: {
    modes: [
      { ratio: 1, amp: 0.5, tau: 0.035 },
      { ratio: 2.2, amp: 0.3, tau: 0.024 },
      { ratio: 3.5, amp: 0.14, tau: 0.016 },
    ],
    duration: 0.25,
    glideCents: 30,
    glideTau: 0.01,
    noise: 1,
    noiseHz: 1200,
    noiseTau: 0.022,
    peak: 0.62,
    contact: 0.0025,
    split: 0,
  },
};

const BLOCK = 64;
/** The pitch the stroke models were voiced at; contact shaping is relative to it. */
const REFERENCE_HZ = 277;
/** Delay and time constant of the "ghe" glide's rise. */
const BEND_DELAY_S = 0.025;
const BEND_TAU_S = 0.11;

/** Spectrum of a raised-cosine contact pulse of `t` seconds at `f` Hz (1 at 0 Hz). */
export function contactSpectrum(f: number, t: number): number {
  const x = f * t;
  if (x === 0) return 1;
  if (Math.abs(x - 1) < 1e-6) return 0.5;
  const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
  return Math.abs(sinc / (1 - x * x));
}

/**
 * Level of a mode at `f` relative to the same mode at the reference pitch, for a contact of `t`
 * seconds: higher drums lose a little of their top, lower ones gain a little. Clamped, so a mode
 * near a zero of the pulse spectrum is never wiped out or blown up.
 */
function contactWeight(f: number, fRef: number, t: number): number {
  const r = contactSpectrum(f, t) / Math.max(1e-3, contactSpectrum(fRef, t));
  return Math.min(1.6, Math.max(0.3, r));
}

/** 0 → 1 over the "ghe" glide: a short wait after the strike, then a smooth rise. */
export function bendShape(t: number): number {
  return t <= BEND_DELAY_S ? 0 : 1 - Math.exp(-(t - BEND_DELAY_S) / BEND_TAU_S);
}

/** Seconds the stroke's buffer lasts. */
export function strokeDuration(stroke: StrokeKind): number {
  return MODELS[stroke].duration;
}

const RINGING = new Set<StrokeKind>(['na', 'tin', 'tun', 'ge', 'nam', 'din', 'chapu', 'thom']);

/** True for strokes whose drum keeps ringing (so the next stroke must damp it). */
export function isRinging(stroke: StrokeKind): boolean {
  return RINGING.has(stroke);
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

  const contactT = vary(model.contact, 0.15);
  const modes: { ratio: number; amp: number; tau: number }[] = [];
  for (const m of model.modes) {
    // Harmonic modes keep their ratio (that is what gives the pitch); the others wander a bit.
    const harmonic = Number.isInteger(m.ratio);
    const ratio = harmonic ? m.ratio * (1 + (rand() * 2 - 1) * 0.002) : vary(m.ratio, 0.02);
    if (p.hz * ratio >= nyquist) continue;
    const amp = vary(m.amp, 0.12) * contactWeight(p.hz * ratio, m.ratio * REFERENCE_HZ, contactT);
    const tau = vary(m.tau, 0.1);
    // Split harmonic modes into two close partials that beat slowly (the fundamental less so).
    const split = harmonic ? model.split * (m.ratio === 1 ? 0.5 : 1) * (0.6 + rand() * 0.8) : 0;
    if (split > 0) {
      const share = 0.55 + rand() * 0.15;
      modes.push({ ratio: ratio * (1 - split / 2), amp: amp * share, tau });
      modes.push({ ratio: ratio * (1 + split / 2), amp: amp * (1 - share), tau: tau * 0.9 });
    } else {
      modes.push({ ratio, amp, tau });
    }
  }
  const glideCents = vary(model.glideCents, 0.3);
  const glideTau = model.glideTau;
  // The glide is rendered exactly as asked: the player spreads it across variants (see
  // `GE_BEND_SPREAD`), so it stays fixed when natural variation is off.
  const bend = p.stroke === 'ge' ? Math.max(0, p.bend ?? 0) : 0;
  const cents = (t: number) => glideCents * Math.exp(-t / glideTau) + (bend > 0 ? bend * bendShape(t) : 0);

  for (const m of modes) {
    const phase0 = rand() * 0.6; // strikes start near zero phase: a clean transient
    let s = Math.sin(phase0);
    let c = Math.cos(phase0);
    // Stop once the mode is 80 dB down.
    const life = Math.min(n, Math.ceil(m.tau * 9.2 * sr));
    for (let b = 0; b < life; b += BLOCK) {
      const len = Math.min(BLOCK, life - b);
      const tMid = (b + len / 2) / sr;
      const f = p.hz * m.ratio * 2 ** (cents(tMid) / 1200);
      if (f >= nyquist) break;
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
