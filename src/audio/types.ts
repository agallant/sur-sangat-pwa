/**
 * Contracts between the audio engine and the instruments plugged into it. New modules (shruti
 * box, harmonium, lehra, metronome...) implement `Instrument` and get their own mixer channel;
 * nothing in the engine or the mixer needs to change.
 */

export type InstrumentId = string;

export interface Instrument {
  readonly id: InstrumentId;
  /** Human-readable name, used in diagnostics and status messages. */
  readonly label: string;
  /**
   * Builds the instrument's audio graph on `ctx`, feeding `output` (its mixer channel). Called
   * once, the first time the instrument is started, after the context is running. May prepare
   * sound buffers, which is why it can be async.
   */
  attach(ctx: BaseAudioContext, output: AudioNode): void | Promise<void>;
  /** Starts sounding at audio-clock time `when`. */
  start(when: number): void;
  /** Stops at audio-clock time `when`, letting already-sounding notes ring out naturally. */
  stop(when: number): void;
  /** True between start() and stop(). */
  readonly playing: boolean;
  /**
   * Called when the audio clock resumes after the context was suspended or interrupted, so a
   * scheduler can re-anchor to the current time instead of catching up on missed notes.
   */
  resync?(now: number): void;
  /** Frees nodes and buffers. */
  dispose(): void;
}

/** Lifecycle of the shared AudioContext, as shown to the player. */
export type EngineStatus =
  /** No context yet: browsers only allow one after a tap or key press. */
  | 'idle'
  | 'starting'
  | 'running'
  /** Suspended by the browser (backgrounded tab, autoplay policy). Needs a tap to resume. */
  | 'suspended'
  /** iOS: another app or a call took the audio session. Needs a tap once it's over. */
  | 'interrupted'
  | 'closed'
  /** The browser has no Web Audio API. */
  | 'unsupported'
  | 'error';

export interface AudioDiagnostics {
  status: EngineStatus;
  sampleRate: number | null;
  /** Seconds, as reported by the browser; null where unsupported (older Safari). */
  baseLatency: number | null;
  outputLatency: number | null;
  currentTime: number | null;
  /** How many times the context had to be resumed after a suspension or interruption. */
  recoveries: number;
  lastError: string | null;
}
