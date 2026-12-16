import { effect, signal } from '@preact/signals';
import { AudioContextManager } from '../audio/AudioContextManager';
import { AudioEngine, type EngineSnapshot } from '../audio/AudioEngine';
import { settings } from '../state/store';

/** The one audio engine the app uses; instruments register themselves on it. */
export const engine = new AudioEngine(
  new AudioContextManager(undefined, settings.peek().audio.latency),
  settings.peek().master,
);

/** Engine state for the UI: status, what is playing, what was interrupted. */
export const engineState = signal<EngineSnapshot>(engine.snapshot());
engine.subscribe((s) => (engineState.value = s));

effect(() => engine.setMaster(settings.value.master));
effect(() => engine.manager.setLatencyHint(settings.value.audio.latency));

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    void engine.handleHidden(document.visibilityState === 'hidden', settings.peek().audio.pauseWhenHidden);
  });
}
