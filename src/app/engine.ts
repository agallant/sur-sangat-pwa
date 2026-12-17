import { effect, signal } from '@preact/signals';
import { AudioContextManager } from '../audio/AudioContextManager';
import { AudioEngine, type EngineSnapshot } from '../audio/AudioEngine';
import { LookaheadClock, WorkerTicker } from '../audio/scheduling/LookaheadClock';
import { TanpuraInstrument } from '../instruments/tanpura/TanpuraInstrument';
import { WorkerRenderer } from '../instruments/tanpura/renderer';
import { tonicHz } from '../music/tuning/pitch';
import { settings } from '../state/store';

const clocks = new Set<LookaheadClock>();

/** Each instrument gets its own scheduling clock, ticking from a worker. */
function makeClock(ctx: BaseAudioContext): LookaheadClock {
  const clock = new LookaheadClock(() => ctx.currentTime, new WorkerTicker());
  clock.setHidden(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  clocks.add(clock);
  return clock;
}

/** The one audio engine the app uses. */
export const engine = new AudioEngine(
  new AudioContextManager(undefined, settings.peek().audio.latency),
  settings.peek().master,
);

export const tanpura = new TanpuraInstrument(new WorkerRenderer(), makeClock);
engine.register(tanpura, settings.peek().tanpura.mix);

/** Engine state for the UI: status, what is playing, what was interrupted. */
export const engineState = signal<EngineSnapshot>(engine.snapshot());
engine.subscribe((s) => (engineState.value = s));

effect(() => engine.setMaster(settings.value.master));
effect(() => engine.manager.setLatencyHint(settings.value.audio.latency));
effect(() => {
  const { tonic, cents } = settings.value.pitch;
  tanpura.setPitch(tonicHz(tonic, cents));
});
effect(() => {
  const { mix, ...config } = settings.value.tanpura;
  engine.setChannel('tanpura', mix);
  tanpura.setConfig(config);
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    for (const c of clocks) c.setHidden(hidden);
    void engine.handleHidden(hidden, settings.peek().audio.pauseWhenHidden);
  });
}
