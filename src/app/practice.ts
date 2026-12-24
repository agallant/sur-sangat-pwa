import { effect, signal } from '@preact/signals';
import { JsonStore } from '../services/storage/localStore';
import { PracticeTracker, addEntry, sanitizeLog, type PracticeEntry } from '../state/practice';
import { findTheka, settings } from '../state/store';
import { engineState } from './engine';

export const PRACTICE_KEY = 'sursangat:practice';
const storage = new JsonStore();

/** Every logged session, oldest first. */
export const practiceLog = signal<PracticeEntry[]>(sanitizeLog(storage.read(PRACTICE_KEY)));
/** False when the last save of the log failed. */
export const practiceSaved = signal(true);

/** Seconds of playing time in the current session, refreshed every second while it runs. */
export const sessionSeconds = signal(0);
/** True once the current session has reached the goal (until the session ends). */
export const goalReached = signal(false);

function save(log: PracticeEntry[]): void {
  practiceLog.value = log;
  practiceSaved.value = storage.write(PRACTICE_KEY, log);
}

export function clearPracticeLog(): void {
  save([]);
}

const tracker = new PracticeTracker((entry) => save(addEntry(practiceLog.peek(), entry)));

effect(() => {
  const { playing } = engineState.value;
  const tabla = settings.value.tabla;
  const tablaOn = playing.has('tabla');
  tracker.update(
    {
      playing: playing.size > 0,
      tabla: tablaOn ? { theka: findTheka(tabla.thekaId)?.name ?? 'Theka', tempo: tabla.tempo } : null,
    },
    Date.now(),
  );
  refresh();
});

function refresh(): void {
  const now = Date.now();
  tracker.expire(now);
  const seconds = tracker.elapsed(now);
  sessionSeconds.value = Math.floor(seconds);
  const goal = settings.peek().practice.goalMinutes;
  if (seconds === 0) goalReached.value = false;
  else if (goal > 0 && seconds >= goal * 60) goalReached.value = true;
}

if (typeof window !== 'undefined') {
  setInterval(refresh, 1000);
  // Closing the app ends the session; it is logged if it was long enough.
  window.addEventListener('pagehide', () => tracker.flush(Date.now()));
}
