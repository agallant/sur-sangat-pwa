import { smoothSet, volumeToGain } from './gain';
import type { InstrumentId } from './types';

export interface ChannelState {
  volume: number;
  muted: boolean;
}

/** One instrument's strip: its own gain (volume × mute) feeding the master bus. */
export class MixerChannel {
  readonly input: GainNode;
  private state: ChannelState;

  constructor(
    private readonly ctx: BaseAudioContext,
    destination: AudioNode,
    initial: ChannelState,
  ) {
    this.state = { ...initial };
    this.input = ctx.createGain();
    this.input.gain.value = this.targetGain();
    this.input.connect(destination);
  }

  get volume(): number {
    return this.state.volume;
  }

  get muted(): boolean {
    return this.state.muted;
  }

  set(state: Partial<ChannelState>): void {
    this.state = { ...this.state, ...state };
    smoothSet(this.input.gain, this.targetGain(), this.ctx.currentTime);
  }

  disconnect(): void {
    this.input.disconnect();
  }

  private targetGain(): number {
    return this.state.muted ? 0 : volumeToGain(this.state.volume);
  }
}

/**
 * Instrument channels → master gain → safety limiter → speakers. The limiter keeps the sum of
 * tabla, tanpura and any future instruments from clipping when everything is turned up; at
 * normal levels it does nothing audible.
 */
export class AudioMixer {
  readonly master: GainNode;
  readonly limiter: DynamicsCompressorNode;
  /** Taps the final output for the level meter (diagnostics); it doesn't change the sound. */
  readonly meter: AnalyserNode | null;
  private meterData: Float32Array<ArrayBuffer> | null = null;
  private readonly channels = new Map<InstrumentId, MixerChannel>();
  private masterState: ChannelState;

  constructor(
    private readonly ctx: BaseAudioContext,
    master: ChannelState,
  ) {
    this.masterState = { ...master };
    this.master = ctx.createGain();
    this.master.gain.value = this.masterGain();
    this.limiter = ctx.createDynamicsCompressor();
    // Brick-wall-ish settings: only peaks near full scale are touched.
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 2;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.2;
    this.master.connect(this.limiter);
    this.limiter.connect(ctx.destination);
    this.meter = typeof ctx.createAnalyser === 'function' ? ctx.createAnalyser() : null;
    if (this.meter) {
      this.meter.fftSize = 2048;
      this.limiter.connect(this.meter);
    }
  }

  /** Output level (RMS over the last ~40 ms) in dBFS; -Infinity when silent or unavailable. */
  outputLevelDb(): number {
    if (!this.meter) return -Infinity;
    this.meterData ??= new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(this.meterData);
    let sum = 0;
    for (const v of this.meterData) sum += v * v;
    const rms = Math.sqrt(sum / this.meterData.length);
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  }

  channel(id: InstrumentId, initial: ChannelState = { volume: 80, muted: false }): MixerChannel {
    let ch = this.channels.get(id);
    if (!ch) {
      ch = new MixerChannel(this.ctx, this.master, initial);
      this.channels.set(id, ch);
    }
    return ch;
  }

  hasChannel(id: InstrumentId): boolean {
    return this.channels.has(id);
  }

  setMaster(state: Partial<ChannelState>): void {
    this.masterState = { ...this.masterState, ...state };
    smoothSet(this.master.gain, this.masterGain(), this.ctx.currentTime);
  }

  getMaster(): ChannelState {
    return { ...this.masterState };
  }

  /** How much the limiter is currently reducing the level, in dB (0 when idle). */
  gainReductionDb(): number {
    const r = this.limiter.reduction as unknown;
    // Old Safari exposed `reduction` as an AudioParam instead of a number.
    if (typeof r === 'number') return r;
    if (r && typeof (r as AudioParam).value === 'number') return (r as AudioParam).value;
    return 0;
  }

  dispose(): void {
    for (const ch of this.channels.values()) ch.disconnect();
    this.channels.clear();
    this.master.disconnect();
    this.limiter.disconnect();
    this.meter?.disconnect();
  }

  private masterGain(): number {
    return this.masterState.muted ? 0 : volumeToGain(this.masterState.volume);
  }
}
