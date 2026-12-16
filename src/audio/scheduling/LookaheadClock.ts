/**
 * The "two clocks" scheduler: a coarse timer wakes up every few tens of milliseconds and asks
 * each task to schedule everything due before `now + lookahead`, at exact AudioContext times.
 * The audio clock alone decides when sound happens; the timer only has to be roughly on time.
 *
 * Browsers throttle timers in background tabs (Chrome to about once a second), so the timer runs
 * in a worker where available, and the lookahead grows while the page is hidden so a late wake-up
 * never leaves a gap. Tempo changes take effect within one lookahead window.
 */

export type ScheduleTask = (until: number, now: number) => void;

export interface Ticker {
  start(intervalMs: number, onTick: () => void): void;
  stop(): void;
}

/** setInterval on the main thread. Used in tests and where workers aren't available. */
export class IntervalTicker implements Ticker {
  private id: ReturnType<typeof setInterval> | null = null;
  start(intervalMs: number, onTick: () => void): void {
    this.stop();
    this.id = setInterval(onTick, intervalMs);
  }
  stop(): void {
    if (this.id !== null) clearInterval(this.id);
    this.id = null;
  }
}

/** Ticks from a dedicated worker, whose timers keep running when the tab is hidden. */
export class WorkerTicker implements Ticker {
  private worker: Worker | null = null;
  private fallback: IntervalTicker | null = null;

  start(intervalMs: number, onTick: () => void): void {
    this.stop();
    try {
      this.worker = new Worker(new URL('./ticker.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = onTick;
      this.worker.onerror = () => {
        // The worker couldn't load (old browser, blocked): carry on with a main-thread timer.
        this.worker?.terminate();
        this.worker = null;
        this.fallback = new IntervalTicker();
        this.fallback.start(intervalMs, onTick);
      };
      this.worker.postMessage({ intervalMs });
    } catch {
      this.fallback = new IntervalTicker();
      this.fallback.start(intervalMs, onTick);
    }
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.fallback?.stop();
    this.fallback = null;
  }
}

export interface ClockOptions {
  intervalMs?: number;
  /** Seconds scheduled ahead while visible. */
  lookahead?: number;
  /** Seconds scheduled ahead while the page is hidden and timers are throttled. */
  hiddenLookahead?: number;
}

export class LookaheadClock {
  private readonly tasks = new Set<ScheduleTask>();
  private running = false;
  private hidden = false;
  readonly intervalMs: number;
  readonly lookahead: number;
  readonly hiddenLookahead: number;

  constructor(
    private readonly now: () => number,
    private readonly ticker: Ticker = new IntervalTicker(),
    options: ClockOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? 25;
    this.lookahead = options.lookahead ?? 0.15;
    this.hiddenLookahead = options.hiddenLookahead ?? 1.5;
  }

  get window(): number {
    return this.hidden ? this.hiddenLookahead : this.lookahead;
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (this.running) this.tick();
  }

  add(task: ScheduleTask): void {
    this.tasks.add(task);
    if (!this.running) {
      this.running = true;
      this.ticker.start(this.intervalMs, () => this.tick());
    }
    // Schedule the first notes right away rather than one interval later.
    task(this.now() + this.window, this.now());
  }

  remove(task: ScheduleTask): void {
    this.tasks.delete(task);
    if (this.tasks.size === 0 && this.running) {
      this.running = false;
      this.ticker.stop();
    }
  }

  get active(): boolean {
    return this.running;
  }

  /** One scheduling pass (called by the ticker; public for tests). */
  tick(): void {
    const now = this.now();
    const until = now + this.window;
    for (const task of this.tasks) task(until, now);
  }
}
