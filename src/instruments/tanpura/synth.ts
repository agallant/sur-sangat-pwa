/**
 * Offline synthesis of one plucked tanpura string into a mono sample buffer. Pure and
 * deterministic (seeded), so it runs in a worker, in tests, or on the main thread alike.
 *
 * What makes a tanpura sound like a tanpura, and how this models it:
 * - A plucked string is rich in harmonics, shaped by where it is plucked (a comb of the
 *   harmonic series) and decaying faster the higher they are.
 * - The jawari (the broad, curved bridge) keeps feeding energy into upper harmonics as the string
 *   grazes it. The result is a bright band of harmonics that blooms just after the pluck and then
 *   slides down the spectrum as the string calms: the tanpura's "shimmer". Modelled as a moving
 *   spectral emphasis whose centre falls over the life of the note.
 * - As the string grazes the curved bridge, the point where it leaves the bridge creeps along it
 *   while the swing dies down. That acts like a comb across the harmonics whose teeth slowly
 *   move: the slow swirl heard inside a sustained tanpura note. Modelled as a cosine comb over
 *   harmonic number whose spacing drifts over the note's life.
 * - A string plucked hard is stretched a little sharp and settles to pitch within a few hundred
 *   milliseconds (tension modulation): a few cents at the start of each pluck.
 * - The gourd and the top plate add broad resonances (fixed in frequency, whatever the note).
 * - Each harmonic wavers a little in level (slow random tremolo), so the sound is alive rather
 *   than static, and the pluck itself has a short noisy transient.
 *
 * These are synthesized, original sounds. The `SoundSource` seam in TanpuraInstrument lets
 * recorded samples replace them later without changing the scheduler or the UI.
 */

export interface StringRenderParams {
  hz: number;
  sampleRate: number;
  /** Seconds of sound to render. */
  duration: number;
  /** 0–1: how strongly the jawari buzz shapes the tone. */
  jawari: number;
  /** Seed for the small random variations (phases, shimmer), so two strings differ. */
  seed: number;
}

/** Small fast PRNG (mulberry32): deterministic variation from a seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_HARMONICS = 48;
const MAX_PARTIAL_HZ = 9000;
const BLOCK = 64;
/** Blocks between pauses in `tanpuraStringSteps`: about 8k samples, 2–3 ms of work on a laptop. */
const BLOCKS_PER_STEP = 128;
/** Initial sharpness of a pluck in cents, and how fast it settles. */
const SETTLE_CENTS = 6;
const SETTLE_TAU_S = 0.12;
/** After this long the settle is below a hundredth of a cent and the pitch is fixed. */
const SETTLE_END_S = SETTLE_TAU_S * 6.5;

/** Broad gourd/plate resonances, as a gain multiplier at frequency f. */
function bodyResponse(f: number): number {
  const l1 = Math.log2(f / 240);
  const l2 = Math.log2(f / 1150);
  const l3 = Math.log2(f / 2900);
  const rolloff = 1 / (1 + (f / 5500) ** 2);
  return (0.55 + 0.9 * Math.exp(-(l1 * l1) / 0.25) + 0.55 * Math.exp(-(l2 * l2) / 0.35) + 0.35 * Math.exp(-(l3 * l3) / 0.2)) * rolloff;
}

/** Renders one string in one go (in the worker, and in tests). */
export function renderTanpuraString(p: StringRenderParams): Float32Array {
  return drain(tanpuraStringSteps(p));
}

/** Runs a stepped render to the end. */
export function drain<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * The same render, pausing every few thousand samples, so a main-thread caller can yield to the
 * page between steps instead of blocking for the whole string.
 */
export function* tanpuraStringSteps(p: StringRenderParams): Generator<void, Float32Array> {
  const sr = p.sampleRate;
  const n = Math.max(1, Math.floor(p.duration * sr));
  const out = new Float32Array(n);
  const rand = rng(p.seed);
  const jaw = Math.min(1, Math.max(0, p.jawari));

  const count = Math.max(1, Math.min(MAX_HARMONICS, Math.floor(Math.min(MAX_PARTIAL_HZ, sr * 0.45) / p.hz)));
  // Lower strings ring longer.
  const baseTau = 3.4 * (130 / p.hz) ** 0.3;
  // Pluck about 1/9 of the way along the string.
  const pluckPos = 0.11 + rand() * 0.015;

  // Per-harmonic state: oscillator (rotating phasor), base amplitude, decay, shimmer.
  const s = new Float64Array(count);
  const c = new Float64Array(count);
  const cw = new Float64Array(count);
  const sw = new Float64Array(count);
  const w0 = new Float64Array(count);
  const amp = new Float64Array(count);
  const tau = new Float64Array(count);
  const shimRate = new Float64Array(count);
  const shimPhase = new Float64Array(count);
  const shimDepth = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const k = i + 1;
    // A whisker of inharmonicity, as in any real string.
    const f = p.hz * k * Math.sqrt(1 + 1.5e-6 * k * k);
    const w = (2 * Math.PI * f) / sr;
    w0[i] = w;
    const phase = rand() * 2 * Math.PI;
    s[i] = Math.sin(phase);
    c[i] = Math.cos(phase);
    cw[i] = Math.cos(w);
    sw[i] = Math.sin(w);
    const comb = 0.25 + 0.75 * Math.abs(Math.sin(Math.PI * k * pluckPos));
    amp[i] = (comb / k ** 0.85) * bodyResponse(f);
    tau[i] = baseTau / (1 + 0.045 * (k - 1));
    shimRate[i] = 0.35 + rand() * 2.2;
    shimPhase[i] = rand() * 2 * Math.PI;
    shimDepth[i] = 0.08 + 0.12 * Math.min(1, k / 12);
  }

  // Jawari band: centre (in harmonic number) starts high and slides down; width in harmonics.
  const bandStart = Math.min(count, 6 + 22 * jaw);
  const bandEnd = Math.min(count, 3 + 3 * jaw);
  const bandTau = 1.1 + 1.8 * jaw;
  const bandWidth = 2.5 + 3 * jaw;
  const bandGain = 3.2 * jaw;
  // Jawari comb: teeth spaced 1/x harmonics apart, x drifting from combFrom to combTo.
  const combDepth = 0.45 * jaw;
  const combFrom = 0.085 + rand() * 0.01;
  const combTo = 0.035 + rand() * 0.01;
  const combTau = 2.2 + 2.5 * jaw;
  const settleCents = SETTLE_CENTS * (0.7 + rand() * 0.6);

  const ampStart = new Float64Array(count);
  const ampEnd = new Float64Array(count);

  for (let b = 0, block = 0; b < n; b += BLOCK, block++) {
    if (block > 0 && block % BLOCKS_PER_STEP === 0) yield;
    const len = Math.min(BLOCK, n - b);
    const t0 = b / sr;
    const t1 = (b + len) / sr;
    const centre0 = bandEnd + (bandStart - bandEnd) * Math.exp(-t0 / bandTau);
    const centre1 = bandEnd + (bandStart - bandEnd) * Math.exp(-t1 / bandTau);
    // The band blooms over the first ~120 ms after the pluck.
    const bloom0 = 1 - Math.exp(-t0 / 0.04);
    const bloom1 = 1 - Math.exp(-t1 / 0.04);
    const x0 = combTo + (combFrom - combTo) * Math.exp(-t0 / combTau);
    const x1 = combTo + (combFrom - combTo) * Math.exp(-t1 / combTau);
    // Pitch settle: retune every harmonic's oscillator while it is still audible.
    if (t0 < SETTLE_END_S) {
      const k = 2 ** ((settleCents * Math.exp(-(t0 + t1) / 2 / SETTLE_TAU_S)) / 1200);
      for (let i = 0; i < count; i++) {
        cw[i] = Math.cos(w0[i]! * k);
        sw[i] = Math.sin(w0[i]! * k);
      }
    } else if (t0 - BLOCK / sr < SETTLE_END_S) {
      for (let i = 0; i < count; i++) {
        cw[i] = Math.cos(w0[i]!);
        sw[i] = Math.sin(w0[i]!);
      }
    }
    for (let i = 0; i < count; i++) {
      const k = i + 1;
      const d0 = (k - centre0) / bandWidth;
      const d1 = (k - centre1) / bandWidth;
      const comb0 = 1 + combDepth * bloom0 * Math.cos(2 * Math.PI * k * x0);
      const comb1 = 1 + combDepth * bloom1 * Math.cos(2 * Math.PI * k * x1);
      const e0 = (1 + bandGain * bloom0 * Math.exp(-0.5 * d0 * d0)) * comb0;
      const e1 = (1 + bandGain * bloom1 * Math.exp(-0.5 * d1 * d1)) * comb1;
      const sh0 = 1 + shimDepth[i]! * Math.sin(shimPhase[i]! + 2 * Math.PI * shimRate[i]! * t0);
      const sh1 = 1 + shimDepth[i]! * Math.sin(shimPhase[i]! + 2 * Math.PI * shimRate[i]! * t1);
      ampStart[i] = amp[i]! * Math.exp(-t0 / tau[i]!) * e0 * sh0;
      ampEnd[i] = amp[i]! * Math.exp(-t1 / tau[i]!) * e1 * sh1;
    }
    for (let i = 0; i < count; i++) {
      let si = s[i]!;
      let ci = c[i]!;
      const a = cw[i]!;
      const bsin = sw[i]!;
      const aStart = ampStart[i]!;
      const step = (ampEnd[i]! - aStart) / len;
      // Skip harmonics that have decayed to nothing (most of a long tail).
      if (aStart < 1e-6 && ampEnd[i]! < 1e-6) {
        // Still advance the phase so the harmonic stays coherent if it returns (it doesn't, but
        // keep the oscillator consistent): rotate by len samples at once.
        const ang = Math.atan2(bsin, a) * len;
        const cr = Math.cos(ang);
        const sr2 = Math.sin(ang);
        const ns = si * cr + ci * sr2;
        ci = ci * cr - si * sr2;
        s[i] = ns;
        c[i] = ci;
        continue;
      }
      let g = aStart;
      for (let j = 0; j < len; j++) {
        out[b + j]! += si * g;
        const ns = si * a + ci * bsin;
        ci = ci * a - si * bsin;
        si = ns;
        g += step;
      }
      // Keep the phasor on the unit circle (rounding drifts it over hundreds of thousands of steps).
      const norm = 1 / Math.sqrt(si * si + ci * ci);
      s[i] = si * norm;
      c[i] = ci * norm;
    }
  }

  // Pluck transient: a few milliseconds of decaying, low-passed noise.
  const noiseLen = Math.min(n, Math.floor(0.03 * sr));
  let lp = 0;
  const lpCoef = Math.exp((-2 * Math.PI * Math.min(4000, p.hz * 12)) / sr);
  for (let j = 0; j < noiseLen; j++) {
    const white = rand() * 2 - 1;
    lp = lp * lpCoef + white * (1 - lpCoef);
    out[j]! += lp * 0.35 * Math.exp(-j / (0.006 * sr));
  }

  // Attack: a 4 ms rise, so the start never clicks.
  const attack = Math.min(n, Math.floor(0.004 * sr));
  for (let j = 0; j < attack; j++) out[j]! *= j / attack;
  // Release: fade the last 300 ms to exact silence.
  const release = Math.min(n, Math.floor(0.3 * sr));
  for (let j = 0; j < release; j++) out[n - 1 - j]! *= j / release;

  let peak = 0;
  for (let j = 0; j < n; j++) peak = Math.max(peak, Math.abs(out[j]!));
  if (peak > 0) {
    const norm = 0.9 / peak;
    for (let j = 0; j < n; j++) out[j]! *= norm;
  }
  return out;
}
