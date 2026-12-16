import type { AudioDiagnostics, EngineStatus } from './types';

export type LatencyHint = 'interactive' | 'balanced' | 'playback';

type ContextFactory = (options: AudioContextOptions) => AudioContext;

interface NavigatorWithAudioSession {
  audioSession?: { type: string };
}

interface WindowWithWebkitAudio {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

/** Picks the browser's AudioContext constructor, including the prefixed one in old Safari. */
export function defaultContextFactory(): ContextFactory | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as WindowWithWebkitAudio;
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  return Ctor ? (options) => new Ctor(options) : null;
}

/**
 * Owns the one AudioContext the whole app shares. Browsers (iOS Safari above all) only let a
 * context start in response to a tap or key press, so `unlock()` must be called from inside such
 * an event handler. Watches the context for suspensions and interruptions (calls, Siri, other
 * apps, backgrounding) and reports them, so the UI can offer a one-tap resume.
 */
export class AudioContextManager {
  private ctx: AudioContext | null = null;
  private status: EngineStatus;
  private readonly listeners = new Set<(status: EngineStatus) => void>();
  private recoveries = 0;
  private lastError: string | null = null;
  private wasRunning = false;
  private readonly factory: ContextFactory | null;

  constructor(
    factory: ContextFactory | null = defaultContextFactory(),
    private latencyHint: LatencyHint = 'playback',
  ) {
    this.factory = factory;
    this.status = factory ? 'idle' : 'unsupported';
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  getStatus(): EngineStatus {
    return this.status;
  }

  onStatusChange(listener: (status: EngineStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Applies to the next context created (the hint can't change on a live one). */
  setLatencyHint(hint: LatencyHint): void {
    this.latencyHint = hint;
  }

  /**
   * Creates the context if needed and resumes it. Call synchronously from a user gesture: the
   * resume() call has to happen before the handler yields, or iOS refuses it.
   * Resolves true when the context is running.
   */
  async unlock(): Promise<boolean> {
    if (!this.factory) return false;
    let ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') {
      try {
        ctx = this.createContext();
      } catch (err) {
        this.fail(err);
        return false;
      }
    }
    if (ctx.state === 'running') {
      this.setStatus('running');
      return true;
    }
    const recovering = this.wasRunning;
    this.setStatus('starting');
    try {
      await ctx.resume();
    } catch (err) {
      this.fail(err);
      return false;
    }
    this.syncStatus();
    const running = (ctx.state as AudioContextState) === 'running';
    // Count recoveries that worked; failed attempts are reported through lastError.
    if (running && recovering) this.recoveries += 1;
    return running;
  }

  /** Suspends the clock (used when the player chose to pause audio while the app is hidden). */
  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') await this.ctx.suspend();
  }

  diagnostics(): AudioDiagnostics {
    const ctx = this.ctx;
    return {
      status: this.status,
      sampleRate: ctx?.sampleRate ?? null,
      baseLatency: ctx && typeof ctx.baseLatency === 'number' ? ctx.baseLatency : null,
      outputLatency: ctx && typeof ctx.outputLatency === 'number' ? ctx.outputLatency : null,
      currentTime: ctx?.currentTime ?? null,
      recoveries: this.recoveries,
      lastError: this.lastError,
    };
  }

  async close(): Promise<void> {
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') await ctx.close();
    this.setStatus(this.factory ? 'idle' : 'unsupported');
  }

  private createContext(): AudioContext {
    // iOS mutes Web Audio with the ring/silent switch unless the session is "playback". Safari
    // 16.4+ exposes that; older versions simply ignore this.
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as NavigatorWithAudioSession | undefined;
    if (nav?.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Not settable in this browser; playback still works, it just follows the mute switch.
      }
    }
    const ctx = this.factory!({ latencyHint: this.latencyHint });
    ctx.addEventListener('statechange', () => this.syncStatus());
    this.ctx = ctx;
    return ctx;
  }

  private syncStatus(): void {
    const state = this.ctx?.state as AudioContextState | 'interrupted' | undefined;
    switch (state) {
      case 'running':
        this.wasRunning = true;
        this.lastError = null;
        this.setStatus('running');
        break;
      case 'suspended':
        // Before the first start, a suspended context is just waiting for a tap.
        this.setStatus(this.wasRunning ? 'suspended' : this.status === 'starting' ? 'starting' : 'idle');
        break;
      case 'interrupted':
        this.setStatus('interrupted');
        break;
      case 'closed':
        this.setStatus('closed');
        break;
      default:
        break;
    }
  }

  private fail(err: unknown): void {
    this.lastError = err instanceof Error ? err.message : String(err);
    this.setStatus('error');
  }

  private setStatus(status: EngineStatus): void {
    if (status === this.status) return;
    this.status = status;
    for (const l of this.listeners) l(status);
  }
}
