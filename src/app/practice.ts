import { computed, effect, signal } from '@preact/signals';
import type { HeardBeat } from '../instruments/tabla/TablaInstrument';
import { THEKAS } from '../music/tabla/catalog';
import { JsonStore } from '../services/storage/localStore';
import { PracticeTracker, addEntry, sanitizeLog, type PlayingState, type PracticeEntry } from '../state/practice';
import { findTheka, settings, userThekas } from '../state/store';
import { engineState, tabla } from './engine';

export const PRACTICE_KEY = 'sursangat:practice';
/**
 * Sessions as they would be logged, written while the app is hidden. A phone can kill a
 * backgrounded browser without a `pagehide`; the next start logs what this holds. Normally just
 * the open session; while the log can't be saved, also the sessions that failed to save.
 */
export const PENDING_KEY = 'sursangat:practice-pending';
const storage = new JsonStore();

const loaded = loadLog();
/** Every logged session, oldest first. */
export const practiceLog = signal<PracticeEntry[]>(loaded.log);
/** False when the last save of the log failed. */
export const practiceSaved = signal(loaded.saved);

/** Seconds of playing time in the current session, refreshed every second while it runs. */
export const sessionSeconds = signal(0);
/** True while the current session has reached the current goal. */
export const goalReached = computed(() => {
  const goal = settings.value.practice.goalMinutes;
  return goal > 0 && sessionSeconds.value >= goal * 60;
});

/** The theka and tempo the tabla was last heard playing, or null before its first beat. */
const heard = signal<{ theka: string; tempo: number } | null>(null);

/** The hidden-app copies; an earlier version stored a single entry rather than a list. */
function readPending(): PracticeEntry[] {
  const raw = storage.read(PENDING_KEY);
  return sanitizeLog(Array.isArray(raw) ? raw : [raw]);
}

/** Puts a session's copy among the hidden-app copies, replacing an older copy of it. */
function keepCopy(entry: PracticeEntry): void {
  storage.write(PENDING_KEY, [...readPending().filter((e) => e.start !== entry.start), entry]);
}

function loadLog(): { log: PracticeEntry[]; saved: boolean } {
  const log = sanitizeLog(storage.read(PRACTICE_KEY));
  // Sessions the browser was closed on while hidden, saved when the app was hidden.
  const logged = new Set(log.map((e) => e.start));
  const pending = readPending().filter((e) => !logged.has(e.start));
  if (pending.length === 0) {
    storage.remove(PENDING_KEY); // none, or already in the log
    return { log, saved: true };
  }
  const next = pending.reduce(addEntry, log);
  // If the log can't be saved, the copies stay, to be tried again on the next start.
  const saved = storage.write(PRACTICE_KEY, next);
  if (saved) storage.remove(PENDING_KEY);
  return { log: next, saved };
}

function save(log: PracticeEntry[]): boolean {
  practiceLog.value = log;
  // A local, not a read of the signal: save runs inside the tracker effect, which mustn't subscribe.
  const saved = storage.write(PRACTICE_KEY, log);
  practiceSaved.value = saved;
  return saved;
}

/** Drops the hidden-app copy, unless the log failed to save and the copy may be all there is. */
function dropPending(): void {
  if (practiceSaved.peek()) storage.remove(PENDING_KEY);
}

const tracker = new PracticeTracker((entry) => {
  // If the log can't be saved, the finished session waits among the copies for the next save.
  if (save(addEntry(practiceLog.peek(), entry))) dropPending();
  else keepCopy(entry);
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

/** Names of thekas chosen while the app runs, kept so a theka deleted mid-play keeps its name. */
const chosenNames = new WeakMap<HeardBeat['theka'], string>();
effect(() => {
  const theka = findTheka(settings.value.tabla.thekaId);
  if (theka) chosenNames.set(theka.parsed, theka.name);
});

function nameOf(theka: HeardBeat['theka']): string {
  return (
    chosenNames.get(theka) ??
    (THEKAS.find((t) => t.parsed === theka) ?? userThekas.peek().find((t) => t.parsed === theka))?.name ??
    'Theka'
  );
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

/** How often a log that failed to save is tried again. */
const RETRY_MS = 5000;
let lastRetry = 0;

function refresh(): void {
  const now = Date.now();
  tracker.expire(now);
  // Retry a failed save now and then, so a reload doesn't bring back what the log no longer holds.
  if (!practiceSaved.peek() && now - lastRetry >= RETRY_MS) {
    lastRetry = now;
    if (save(practiceLog.peek())) dropPending();
  }
  sessionSeconds.value = Math.floor(tracker.elapsed(now));
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') checkpoint(now);
}

function checkpoint(now: number): void {
  // First, as taking it may split off and save a finished part of the session.
  const entry = tracker.snapshot(now);
  // After a failed save, retry the log: once it is saved, older copies aren't needed.
  const saved = practiceSaved.peek() || save(practiceLog.peek());
  // While the log can't be saved, keep the copies of other sessions; replace this session's own.
  const kept = saved ? [] : readPending().filter((e) => e.start !== entry?.start);
  const copies = entry ? [...kept, entry] : kept;
  if (copies.length > 0) storage.write(PENDING_KEY, copies);
  else storage.remove(PENDING_KEY);
}

if (typeof window !== 'undefined') {
  setInterval(refresh, 1000);
  document.addEventListener('visibilitychange', () => {
    // Hidden: keep a copy in case the browser is killed. Back: the session carries on as usual.
    if (document.visibilityState === 'hidden') checkpoint(Date.now());
    else dropPending();
  });
  // Closing the app ends the session; it is logged if it was long enough.
  window.addEventListener('pagehide', () => tracker.flush(Date.now()));
  // A page restored from the back/forward cache: whatever still plays starts a new session.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) tracker.update(playingState(), Date.now());
  });
}
