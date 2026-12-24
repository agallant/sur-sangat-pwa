import { effect, signal } from '@preact/signals';
import { ScreenWakeLock, type WakeLockStatus } from '../services/wakeLock';
import { settings } from '../state/store';
import { engineState } from './engine';

/** The app's screen wake lock: held while anything plays, if the setting is on (the default). */
export const screenWake = new ScreenWakeLock();

export const wakeStatus = signal<WakeLockStatus>(screenWake.status);
screenWake.subscribe((s) => (wakeStatus.value = s));

effect(() => {
  screenWake.setWanted(settings.value.display.keepAwake && engineState.value.playing.size > 0);
});
