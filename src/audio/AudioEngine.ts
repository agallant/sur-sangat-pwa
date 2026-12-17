import { AudioContextManager } from './AudioContextManager';
import { AudioMixer, type ChannelState } from './AudioMixer';
import type { AudioDiagnostics, EngineStatus, Instrument, InstrumentId } from './types';

/** Delay between a tap and the first note, so the first note is never scheduled in the past. */
export const START_DELAY_S = 0.06;

export interface EngineSnapshot {
  status: EngineStatus;
  playing: ReadonlySet<InstrumentId>;
  /** Instruments that were playing when the audio was interrupted, waiting for a tap. */
  interrupted: ReadonlySet<InstrumentId>;
  /** Instruments asked to start that are still preparing (unlocking audio, loading sounds). */
  starting: ReadonlySet<InstrumentId>;
}

/**
 * The app's single entry point to sound. Owns the shared context (through AudioContextManager),
 * the mixer, and the registered instruments, and keeps their lifecycle consistent: start/stop per
 * instrument or all at once, master pause/resume, and recovery after the browser or the OS takes
 * the audio away. UI code talks to this class only; instruments never see the UI.
 */
export class AudioEngine {
  private mixer: AudioMixer | null = null;
  private readonly instruments = new Map<InstrumentId, Instrument>();
  private readonly attached = new Set<InstrumentId>();
  private readonly attaching = new Map<InstrumentId, Promise<void>>();
  private readonly channelState = new Map<InstrumentId, ChannelState>();
  private masterState: ChannelState;
  private readonly pending = new Map<InstrumentId, number>();
  private pausedSet = new Set<InstrumentId>();
  private interruptedSet = new Set<InstrumentId>();
  private readonly listeners = new Set<(s: EngineSnapshot) => void>();
  private startToken = 0;

  constructor(
    readonly manager: AudioContextManager = new AudioContextManager(),
    master: ChannelState = { volume: 80, muted: false },
  ) {
    this.masterState = { ...master };
    manager.onStatusChange((status) => this.onContextStatus(status));
  }

  register(instrument: Instrument, channel: ChannelState = { volume: 80, muted: false }): void {
    if (this.instruments.has(instrument.id)) throw new Error(`Instrument "${instrument.id}" is already registered`);
    this.instruments.set(instrument.id, instrument);
    this.channelState.set(instrument.id, { ...channel });
  }

  instrument<T extends Instrument = Instrument>(id: InstrumentId): T | undefined {
    return this.instruments.get(id) as T | undefined;
  }

  get context(): AudioContext | null {
    return this.manager.context;
  }

  subscribe(listener: (s: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): EngineSnapshot {
    const playing = new Set<InstrumentId>();
    for (const [id, inst] of this.instruments) if (inst.playing) playing.add(id);
    return {
      status: this.manager.getStatus(),
      playing,
      interrupted: new Set(this.interruptedSet),
      starting: new Set(this.pending.keys()),
    };
  }

  isPlaying(id: InstrumentId): boolean {
    return this.instruments.get(id)?.playing ?? false;
  }

  /** Starts (or resumes) the audio clock. Call from a tap or key handler. */
  async unlock(): Promise<boolean> {
    const ok = await this.manager.unlock();
    if (ok) this.ensureMixer();
    return ok;
  }

  /** Starts one instrument. Call from a tap or key handler (see unlock). */
  async start(id: InstrumentId): Promise<boolean> {
    const inst = this.instruments.get(id);
    if (!inst) return false;
    const token = ++this.startToken;
    this.pending.set(id, token);
    this.emit();
    // Gives up on this start, unless a newer start or a stop() has already taken it over.
    const fail = () => {
      if (this.pending.get(id) === token) this.pending.delete(id);
      this.emit();
      return false;
    };
    let ok: boolean;
    try {
      ok = await this.unlock();
    } catch {
      return fail();
    }
    if (!ok) return fail();
    // A stop() while we were preparing cancels this start.
    if (this.pending.get(id) !== token) return false;
    const ctx = this.manager.context!;
    try {
      await this.attach(inst, ctx);
    } catch (err) {
      console.error(`Could not prepare ${inst.label}`, err);
      return fail();
    }
    if (this.pending.get(id) !== token) return false;
    this.pending.delete(id);
    if (!inst.playing) inst.start(ctx.currentTime + START_DELAY_S);
    this.pausedSet.delete(id);
    this.interruptedSet.delete(id);
    this.emit();
    return true;
  }

  stop(id: InstrumentId): void {
    this.pending.delete(id);
    this.pausedSet.delete(id);
    this.interruptedSet.delete(id);
    const inst = this.instruments.get(id);
    const ctx = this.manager.context;
    if (inst?.playing && ctx) inst.stop(ctx.currentTime);
    this.emit();
  }

  async toggle(id: InstrumentId): Promise<void> {
    if (this.isPlaying(id) || this.pending.has(id)) this.stop(id);
    else await this.start(id);
  }

  stopAll(): void {
    for (const id of this.instruments.keys()) this.stop(id);
    this.pausedSet.clear();
    this.interruptedSet.clear();
    this.emit();
  }

  /** Master pause: stops everything, remembering what was playing for masterPlay(). */
  pauseAll(): void {
    const wasPlaying = [...this.instruments.keys()].filter((id) => this.isPlaying(id) || this.pending.has(id));
    for (const id of wasPlaying) this.stop(id);
    this.pausedSet = new Set(wasPlaying);
    this.emit();
  }

  /**
   * Master play: resumes what pauseAll() (or an interruption) stopped; with nothing to resume,
   * starts every instrument.
   */
  async playAll(): Promise<void> {
    const remembered = new Set([...this.pausedSet, ...this.interruptedSet]);
    const ids = remembered.size > 0 ? [...remembered] : [...this.instruments.keys()];
    await Promise.all(ids.map((id) => this.start(id)));
  }

  anyPlaying(): boolean {
    for (const id of this.instruments.keys()) if (this.isPlaying(id) || this.pending.has(id)) return true;
    return false;
  }

  /** Resumes after a suspension or interruption, restarting what was cut off. Call from a tap. */
  async recover(): Promise<boolean> {
    const ok = await this.unlock();
    if (!ok) return false;
    const now = this.manager.context!.currentTime;
    for (const inst of this.instruments.values()) if (inst.playing) inst.resync?.(now);
    // start() forgets each one once it is playing again; any that fail stay listed (and the
    // banner stays up) so the player can try again.
    await Promise.all([...this.interruptedSet].map((id) => this.start(id)));
    this.emit();
    return true;
  }

  setMaster(state: Partial<ChannelState>): void {
    this.masterState = { ...this.masterState, ...state };
    this.mixer?.setMaster(state);
  }

  setChannel(id: InstrumentId, state: Partial<ChannelState>): void {
    const next = { ...(this.channelState.get(id) ?? { volume: 80, muted: false }), ...state };
    this.channelState.set(id, next);
    if (this.mixer?.hasChannel(id)) this.mixer.channel(id).set(state);
  }

  diagnostics(): AudioDiagnostics & { limiterReductionDb: number; outputLevelDb: number } {
    return {
      ...this.manager.diagnostics(),
      limiterReductionDb: this.mixer?.gainReductionDb() ?? 0,
      outputLevelDb: this.mixer?.outputLevelDb() ?? -Infinity,
    };
  }

  /**
   * Optional "pause when hidden" behavior; the default keeps playing in the background. What it
   * stops is remembered like an interruption, so the Resume button (or Play all) brings it back.
   */
  async handleHidden(hidden: boolean, pauseWhenHidden: boolean): Promise<void> {
    if (!pauseWhenHidden || !hidden || !this.anyPlaying()) return;
    const ctx = this.manager.context;
    for (const [id, inst] of this.instruments) {
      if (inst.playing || this.pending.has(id)) {
        this.pending.delete(id);
        this.interruptedSet.add(id);
        if (inst.playing && ctx) inst.stop(ctx.currentTime);
      }
    }
    this.emit();
    await this.manager.suspend();
  }

  async dispose(): Promise<void> {
    this.stopAll();
    for (const inst of this.instruments.values()) inst.dispose();
    this.mixer?.dispose();
    this.mixer = null;
    this.attached.clear();
    await this.manager.close();
  }

  private ensureMixer(): AudioMixer {
    if (!this.mixer) this.mixer = new AudioMixer(this.manager.context!, this.masterState);
    return this.mixer;
  }

  private attach(inst: Instrument, ctx: AudioContext): Promise<void> {
    if (this.attached.has(inst.id)) return Promise.resolve();
    let p = this.attaching.get(inst.id);
    if (!p) {
      const channel = this.ensureMixer().channel(inst.id, this.channelState.get(inst.id));
      p = Promise.resolve(inst.attach(ctx, channel.input)).then(
        () => {
          this.attached.add(inst.id);
          this.attaching.delete(inst.id);
        },
        (err: unknown) => {
          // Forget the failed attempt so the next start tries again.
          this.attaching.delete(inst.id);
          throw err;
        },
      );
      this.attaching.set(inst.id, p);
    }
    return p;
  }

  private onContextStatus(status: EngineStatus): void {
    if (status === 'suspended' || status === 'interrupted') {
      // The clock stopped under the instruments. Stop them cleanly and remember them, so one
      // tap brings everything back in time rather than replaying a burst of missed notes.
      const ctx = this.manager.context;
      for (const [id, inst] of this.instruments) {
        if (inst.playing) {
          this.interruptedSet.add(id);
          if (ctx) inst.stop(ctx.currentTime);
        }
      }
    }
    this.emit();
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const l of this.listeners) l(snap);
  }
}
