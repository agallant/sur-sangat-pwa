import { computed, effect, signal } from '@preact/signals';
import type { HeardBeat } from '../instruments/tabla/TablaInstrument';
import { THEKAS } from '../music/tabla/catalog';
import { JsonStore } from '../services/storage/localStore';
import { PracticeTracker, addEntry, sanitizeLog, type PlayingState, type PracticeEntry } from '../state/practice';
import { settings, userThekas } from '../state/store';
import { engineState, tabla } from './engine';

export const PRACTICE_KEY = 'sursangat:practice';
/**
 * The open session as it would be logged, written while the app is hidden. A phone can kill a
 * backgrounded browser without a `pagehide`; the next start logs what this holds.
 */
export const PENDING_KEY = 'sursangat:practice-pending';
const storage = new JsonStore();

/** Every logged session, oldest first. */
export const practiceLog = signal<PracticeEntry[]>(loadLog());
/** False when the last save of the log failed. */
export const practiceSaved = signal(true);

/** Seconds of playing time in the current session, refreshed every second while it runs. */
export const sessionSeconds = signal(0);
/** True while the current session has reached the current goal. */
export const goalReached = computed(() => {
  const goal = settings.value.practice.goalMinutes;
  return goal > 0 && sessionSeconds.value >= goal * 60;
});

/** The theka and tempo the tabla was last heard playing, or null before its first beat. */
const heard = signal<{ theka: string; tempo: number } | null>(null);

function loadLog(): PracticeEntry[] {
  const log = sanitizeLog(storage.read(PRACTICE_KEY));
  // A session the browser was closed on while hidden, saved when the app was hidden.
  const [pending] = sanitizeLog([storage.read(PENDING_KEY)]);
  if (!pending) return log;
  const next = log.some((e) => e.start === pending.start) ? log : addEntry(log, pending);
  if (storage.write(PRACTICE_KEY, next)) storage.remove(PENDING_KEY);
  return next;
}

function save(log: PracticeEntry[]): void {
  practiceLog.value = log;
  practiceSaved.value = storage.write(PRACTICE_KEY, log);
}

const tracker = new PracticeTracker((entry) => {
  save(addEntry(practiceLog.peek(), entry));
  storage.remove(PENDING_KEY);
});

function playingState(): PlayingState {
  const playing = engineState.value.playing;
  return { playing: playing.size > 0, tabla: playing.has('tabla') ? heard.value : null };
}

/** Deletes every logged session, and the current one, so none of it comes back. */
export function clearPracticeLog(): void {
  tracker.discard();
  storage.remove(PENDING_KEY);
  save([]);
  // If something is playing, a new session starts from now.
  tracker.update(playingState(), Date.now());
  refresh();
}

function nameOf(theka: HeardBeat['theka']): string {
  return (THEKAS.find((t) => t.parsed === theka) ?? userThekas.peek().find((t) => t.parsed === theka))?.name ?? 'Theka';
}

tabla.onHeard((beat) => {
  heard.value = { theka: nameOf(beat.theka), tempo: beat.tempo };
});

effect(() => {
  // Until the tabla's next first beat, nothing it played before counts as heard.
  if (!engineState.value.playing.has('tabla')) heard.value = null;
});

effect(() => {
  tracker.update(playingState(), Date.now());
  refresh();
});

function refresh(): void {
  const now = Date.now();
  tracker.expire(now);
  sessionSeconds.value = Math.floor(tracker.elapsed(now));
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') checkpoint(now);
}

function checkpoint(now: number): void {
  const entry = tracker.snapshot(now);
  if (entry) storage.write(PENDING_KEY, entry);
  else storage.remove(PENDING_KEY);
}

if (typeof window !== 'undefined') {
  setInterval(refresh, 1000);
  document.addEventListener('visibilitychange', () => {
    // Hidden: keep a copy in case the browser is killed. Back: the session carries on as usual.
    if (document.visibilityState === 'hidden') checkpoint(Date.now());
    else storage.remove(PENDING_KEY);
  });
  // Closing the app ends the session; it is logged if it was long enough.
  window.addEventListener('pagehide', () => tracker.flush(Date.now()));
  // A page restored from the back/forward cache: whatever still plays starts a new session.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) tracker.update(playingState(), Date.now());
  });
}
