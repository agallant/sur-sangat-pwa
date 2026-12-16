import { describe, expect, it } from 'vitest';
import { AudioContextManager } from '../../src/audio/AudioContextManager';
import { AudioEngine } from '../../src/audio/AudioEngine';
import type { Instrument } from '../../src/audio/types';
import { FakeAudioContext } from '../fakes/fakeAudioContext';

class TestInstrument implements Instrument {
  playing = false;
  attachCount = 0;
  starts: number[] = [];
  stops: number[] = [];
  constructor(readonly id: string) {}
  get label() {
    return this.id;
  }
  async attach() {
    this.attachCount += 1;
  }
  start(when: number) {
    this.playing = true;
    this.starts.push(when);
  }
  stop(when: number) {
    this.playing = false;
    this.stops.push(when);
  }
  dispose() {}
}

function setup() {
  let ctx: FakeAudioContext | null = null;
  const manager = new AudioContextManager(() => {
    ctx = new FakeAudioContext();
    return ctx as unknown as AudioContext;
  });
  const engine = new AudioEngine(manager);
  const tabla = new TestInstrument('tabla');
  const tanpura = new TestInstrument('tanpura');
  engine.register(tabla);
  engine.register(tanpura);
  return { engine, manager, tabla, tanpura, ctx: () => ctx! };
}

describe('AudioContextManager', () => {
  it('reports unsupported when the browser has no Web Audio', async () => {
    const m = new AudioContextManager(null);
    expect(m.getStatus()).toBe('unsupported');
    expect(await m.unlock()).toBe(false);
  });

  it('creates the context lazily, on unlock', async () => {
    const { manager } = setup();
    expect(manager.context).toBeNull();
    expect(manager.getStatus()).toBe('idle');
    expect(await manager.unlock()).toBe(true);
    expect(manager.getStatus()).toBe('running');
  });

  it('distinguishes an OS interruption from a suspension', async () => {
    const { manager, ctx } = setup();
    await manager.unlock();
    ctx().setState('interrupted');
    expect(manager.getStatus()).toBe('interrupted');
    await manager.unlock();
    expect(manager.getStatus()).toBe('running');
    ctx().setState('suspended');
    expect(manager.getStatus()).toBe('suspended');
    expect(manager.diagnostics().recoveries).toBe(1);
  });

  it('counts only recoveries that succeeded', async () => {
    let ctx: FakeAudioContext | null = null;
    const manager = new AudioContextManager(() => {
      ctx = new FakeAudioContext();
      return ctx as unknown as AudioContext;
    });
    await manager.unlock();
    ctx!.setState('interrupted');
    const resume = ctx!.resume.bind(ctx!);
    ctx!.resume = async () => {
      throw new Error('still in a call');
    };
    expect(await manager.unlock()).toBe(false);
    expect(manager.diagnostics()).toMatchObject({ recoveries: 0, lastError: 'still in a call' });
    ctx!.resume = resume;
    expect(await manager.unlock()).toBe(true);
    expect(manager.diagnostics().recoveries).toBe(1);
  });

  it('reports a failure to create the context', async () => {
    const m = new AudioContextManager(() => {
      throw new Error('no device');
    });
    expect(await m.unlock()).toBe(false);
    expect(m.getStatus()).toBe('error');
    expect(m.diagnostics().lastError).toBe('no device');
  });
});

describe('AudioEngine', () => {
  it('plays each instrument independently', async () => {
    const { engine, tabla, tanpura } = setup();
    await engine.start('tanpura');
    expect(tanpura.playing).toBe(true);
    expect(tabla.playing).toBe(false);
    await engine.start('tabla');
    expect(engine.snapshot().playing).toEqual(new Set(['tabla', 'tanpura']));
    engine.stop('tanpura');
    expect(tanpura.playing).toBe(false);
    expect(tabla.playing).toBe(true);
  });

  it('schedules the first note slightly ahead of the clock', async () => {
    const { engine, tabla, ctx } = setup();
    await engine.start('tabla');
    expect(tabla.starts[0]).toBeGreaterThan(ctx().currentTime);
  });

  it('attaches an instrument only once', async () => {
    const { engine, tabla } = setup();
    await engine.start('tabla');
    engine.stop('tabla');
    await engine.start('tabla');
    expect(tabla.attachCount).toBe(1);
  });

  it('cancels a pending start when stopped before it began', async () => {
    const { engine, tabla } = setup();
    const p = engine.start('tabla');
    engine.stop('tabla');
    expect(await p).toBe(false);
    expect(tabla.playing).toBe(false);
  });

  it('master pause remembers what was playing and play resumes exactly that', async () => {
    const { engine, tabla, tanpura } = setup();
    await engine.start('tanpura');
    engine.pauseAll();
    expect(engine.anyPlaying()).toBe(false);
    await engine.playAll();
    expect(tanpura.playing).toBe(true);
    expect(tabla.playing).toBe(false);
  });

  it('master play with nothing to resume starts every instrument', async () => {
    const { engine, tabla, tanpura } = setup();
    await engine.playAll();
    expect(tabla.playing && tanpura.playing).toBe(true);
    engine.stopAll();
    expect(engine.anyPlaying()).toBe(false);
  });

  it('stops instruments on interruption and restarts them on recover', async () => {
    const { engine, tabla, tanpura, ctx } = setup();
    await engine.start('tabla');
    ctx().setState('interrupted');
    expect(tabla.playing).toBe(false);
    expect(engine.snapshot().interrupted).toEqual(new Set(['tabla']));
    expect(await engine.recover()).toBe(true);
    expect(tabla.playing).toBe(true);
    expect(tanpura.playing).toBe(false);
    expect(engine.snapshot().interrupted.size).toBe(0);
  });

  it('forgets a start whose audio unlock failed, so the next tap retries', async () => {
    const manager = new AudioContextManager(() => {
      throw new Error('no device');
    });
    const engine = new AudioEngine(manager);
    engine.register(new TestInstrument('tabla'));
    expect(await engine.start('tabla')).toBe(false);
    expect(engine.anyPlaying()).toBe(false);
    expect(engine.snapshot().starting.size).toBe(0);
  });

  it('retries an instrument whose preparation failed', async () => {
    const { engine, tabla } = setup();
    let fail = true;
    tabla.attach = async () => {
      tabla.attachCount += 1;
      if (fail) throw new Error('could not load');
    };
    expect(await engine.start('tabla')).toBe(false);
    expect(engine.anyPlaying()).toBe(false);
    fail = false;
    expect(await engine.start('tabla')).toBe(true);
    expect(tabla.attachCount).toBe(2);
    expect(tabla.playing).toBe(true);
  });

  it('brings back what "pause when hidden" stopped', async () => {
    const { engine, tabla, tanpura } = setup();
    await engine.start('tanpura');
    await engine.handleHidden(true, true);
    expect(tanpura.playing).toBe(false);
    expect(engine.snapshot().interrupted).toEqual(new Set(['tanpura']));
    await engine.recover();
    expect(tanpura.playing).toBe(true);
    expect(tabla.playing).toBe(false);
  });

  it('keeps playing in the background by default', async () => {
    const { engine, tanpura } = setup();
    await engine.start('tanpura');
    await engine.handleHidden(true, false);
    expect(tanpura.playing).toBe(true);
  });

  it('rejects duplicate instrument ids', () => {
    const { engine } = setup();
    expect(() => engine.register(new TestInstrument('tabla'))).toThrow();
  });
});
