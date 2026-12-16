import type { Ticker } from '../../src/audio/scheduling/LookaheadClock';

/** A ticker driven by the test: call `fire()` to simulate one timer wake-up. */
export class ManualTicker implements Ticker {
  running = false;
  private cb: (() => void) | null = null;
  start(_ms: number, onTick: () => void) {
    this.running = true;
    this.cb = onTick;
  }
  stop() {
    this.running = false;
    this.cb = null;
  }
  fire() {
    this.cb?.();
  }
}
