import { describe, expect, it } from 'vitest';
import { LookaheadClock } from '../../src/audio/scheduling/LookaheadClock';
import { ManualTicker } from '../fakes/manualTicker';

describe('LookaheadClock', () => {
  it('asks tasks to schedule up to now + lookahead, on every tick', () => {
    let now = 5;
    const ticker = new ManualTicker();
    const clock = new LookaheadClock(() => now, ticker, { lookahead: 0.2 });
    const windows: number[] = [];
    clock.add((until) => windows.push(until));
    expect(windows).toEqual([5.2]); // immediately on add
    now = 5.1;
    ticker.fire();
    expect(windows[1]).toBeCloseTo(5.3, 10);
  });

  it('looks further ahead while hidden, when timers are throttled', () => {
    const ticker = new ManualTicker();
    const clock = new LookaheadClock(() => 0, ticker, { lookahead: 0.1, hiddenLookahead: 2 });
    const windows: number[] = [];
    clock.add((until) => windows.push(until));
    clock.setHidden(true);
    expect(windows.at(-1)).toBe(2);
    clock.setHidden(false);
    ticker.fire();
    expect(windows.at(-1)).toBe(0.1);
  });

  it('runs the timer only while there are tasks', () => {
    const ticker = new ManualTicker();
    const clock = new LookaheadClock(() => 0, ticker);
    const task = () => undefined;
    clock.add(task);
    expect(ticker.running).toBe(true);
    clock.remove(task);
    expect(ticker.running).toBe(false);
    expect(clock.active).toBe(false);
  });
});
