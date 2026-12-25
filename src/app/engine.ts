import { effect, signal } from '@preact/signals';
import { AudioContextManager } from '../audio/AudioContextManager';
import { AudioEngine, type EngineSnapshot } from '../audio/AudioEngine';
import { LookaheadClock, WorkerTicker } from '../audio/scheduling/LookaheadClock';
import { TablaInstrument } from '../instruments/tabla/TablaInstrument';
import { workerStrokeRenderer } from '../instruments/tabla/renderer';
import { TanpuraInstrument } from '../instruments/tanpura/TanpuraInstrument';
import { workerStringRenderer } from '../instruments/tanpura/renderer';
import { DEFAULT_THEKA_ID, thekaById } from '../music/tabla/catalog';
import { tablaPitch } from '../music/tabla/config';
import { clampTempo } from '../music/tabla/tempo';
import { saHz } from '../music/tuning/pitch';
import { findTheka, settings, updateSettings } from '../state/store';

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

export const tanpura = new TanpuraInstrument(workerStringRenderer(), makeClock);
engine.register(tanpura, settings.peek().tanpura.mix);

export const tabla = new TablaInstrument(workerStrokeRenderer(), makeClock);
engine.register(tabla, settings.peek().tabla.mix);
// A tempo ramp steps the tempo at sam: show it, and keep it, as if the player had set it.
tabla.onTempoChange((tempo) => updateSettings((s) => ({ ...s, tabla: { ...s.tabla, tempo } })));

/** The player chose a tempo: applied at once, even if a ramp step is queued for the same value shown. */
export function chooseTablaTempo(tempo: number): void {
  const t = clampTempo(tempo);
  tabla.chooseTempo(t);
  updateSettings((s) => ({ ...s, tabla: { ...s.tabla, tempo: t } }));
}

/** Engine state for the UI: status, what is playing, what was interrupted. */
export const engineState = signal<EngineSnapshot>(engine.snapshot());
engine.subscribe((s) => (engineState.value = s));

effect(() => engine.setMaster(settings.value.master));
effect(() => engine.manager.setLatencyHint(settings.value.audio.latency));
effect(() => {
  const { pitch } = settings.value;
  tanpura.setPitch(saHz(pitch), pitch.temperament);
});
effect(() => {
  const { mix, ...config } = settings.value.tanpura;
  engine.setChannel('tanpura', mix);
  tanpura.setConfig(config);
});
effect(() => {
  const { pitch, tabla: t } = settings.value;
  const { dayanHz, bayanHz } = tablaPitch(pitch, t.teep, t.bayanTune);
  tabla.setPitch(dayanHz, bayanHz);
  tabla.setLehraTuning(saHz(pitch), pitch.temperament);
});
effect(() => {
  const { mix, ...config } = settings.value.tabla;
  engine.setChannel('tabla', mix);
  tabla.setTheka((findTheka(config.thekaId) ?? thekaById(DEFAULT_THEKA_ID)!).parsed);
  tabla.setConfig(config);
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    for (const c of clocks) c.setHidden(hidden);
    void engine.handleHidden(hidden, settings.peek().audio.pauseWhenHidden);
  });
}
