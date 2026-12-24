import { computed, effect, signal } from '@preact/signals';
import { thekaById, type Theka } from '../music/tabla/catalog';
import { NotationError } from '../music/tabla/notation';
import { JsonStore } from '../services/storage/localStore';
import {
  EMPTY_LIBRARY,
  MAX_PRESETS,
  MAX_USER_THEKAS,
  applySession,
  cleanName,
  newId,
  normalizeNotation,
  sanitizeLibrary,
  sessionOf,
  starterPresets,
  thekaChecker,
  toTheka,
  userThekaProblem,
  withSuffix,
  type Library,
  type Preset,
  type UserTheka,
} from './library';
import { DEFAULT_SETTINGS, sanitizeSettings, type AppSettings } from './settings';

export const SETTINGS_KEY = 'sursangat:settings';
export const LIBRARY_KEY = 'sursangat:library';
const SAVE_DELAY_MS = 400;

const storage = new JsonStore();

function loadLibrary(): Library {
  const stored = storage.read(LIBRARY_KEY);
  // First run: start with the starter presets. After that, an emptied list stays empty.
  if (stored === undefined) return { ...EMPTY_LIBRARY, presets: starterPresets() };
  return sanitizeLibrary(stored).library;
}

/** The player's presets and thekas. Loaded before settings, which may refer to their thekas. */
export const library = signal<Library>(loadLibrary());

const known = () => thekaChecker(library.peek().thekas);

/** The live settings. Replace the whole object (see updateSettings) so subscribers re-render. */
export const settings = signal<AppSettings>(sanitizeSettings(storage.read(SETTINGS_KEY) ?? DEFAULT_SETTINGS, known()));

/** False when the last save failed (private browsing, full storage). */
export const settingsSaved = signal(true);

export function updateSettings(change: (current: AppSettings) => AppSettings): void {
  settings.value = sanitizeSettings(change(settings.value), known());
}

export function resetSettings(): void {
  settings.value = sanitizeSettings(DEFAULT_SETTINGS, known());
}

// ---------- Thekas ----------

/**
 * Playable thekas, per stored record. A record is replaced only when the theka is edited, so an
 * unchanged theka keeps the same playable object across other library changes (a preset saved
 * or renamed): the tabla sees no theka change and keeps its cycle going.
 */
const playable = new WeakMap<UserTheka, Theka>();

function playableOf(t: UserTheka): Theka {
  let theka = playable.get(t);
  if (!theka) {
    theka = toTheka(t);
    playable.set(t, theka);
  }
  return theka;
}

/** The player's thekas, playable (invalid ones can't get in: see sanitizeUserTheka). */
export const userThekas = computed<Theka[]>(() => library.value.thekas.map(playableOf));

/** Any theka by id: built-in or the player's own. */
export function findTheka(id: string): Theka | undefined {
  return thekaById(id) ?? userThekas.value.find((t) => t.id === id);
}

function setLibrary(next: Library): void {
  library.value = next;
  // A deleted theka may have been selected: re-check settings against what exists now.
  updateSettings((s) => s);
}

/**
 * Saves a new or edited theka and returns its id, or null when the library is full. Throws
 * NotationError if the notation can't be saved: the same check (userThekaProblem) as loading
 * and importing, so a saved theka always reloads.
 */
export function saveUserTheka(theka: Omit<UserTheka, 'id' | 'updatedAt'> & { id?: string }): string | null {
  const lib = library.value;
  const existing = theka.id ? lib.thekas.find((t) => t.id === theka.id) : undefined;
  if (!existing && lib.thekas.length >= MAX_USER_THEKAS) return null;
  const entry: UserTheka = {
    ...theka,
    id: existing?.id ?? newId('u-'),
    name: cleanName(theka.name, 'My theka'),
    taal: cleanName(theka.taal, cleanName(theka.name, 'My theka')),
    notation: normalizeNotation(theka.notation),
    markers: theka.markers.map((m) => m.trim()),
    updatedAt: Date.now(),
  };
  if (theka.ending) entry.ending = { notation: normalizeNotation(theka.ending.notation), every: theka.ending.every };
  else delete entry.ending;
  const problem = userThekaProblem(entry.notation, entry.markers, entry.ending);
  if (problem) throw new NotationError(problem);
  setLibrary({
    ...lib,
    thekas: existing ? lib.thekas.map((t) => (t.id === entry.id ? entry : t)) : [...lib.thekas, entry],
  });
  return entry.id;
}

export function deleteUserTheka(id: string): void {
  setLibrary({ ...library.value, thekas: library.value.thekas.filter((t) => t.id !== id) });
}

// ---------- Presets ----------

/** Saves the current session as a new preset; null when the list is full. */
export function savePreset(name: string): Preset | null {
  const lib = library.value;
  if (lib.presets.length >= MAX_PRESETS) return null;
  const preset: Preset = {
    id: newId('p-'),
    name: cleanName(name, `Preset ${lib.presets.length + 1}`),
    session: sessionOf(settings.value),
    updatedAt: Date.now(),
  };
  setLibrary({ ...lib, presets: [...lib.presets, preset] });
  return preset;
}

/** Stores the current session into an existing preset. */
export function overwritePreset(id: string): void {
  const session = sessionOf(settings.value);
  setLibrary({
    ...library.value,
    presets: library.value.presets.map((p) => (p.id === id ? { ...p, session, updatedAt: Date.now() } : p)),
  });
}

/** Renames a preset; false (and nothing changes) if the new name is blank. */
export function renamePreset(id: string, name: string): boolean {
  if (cleanName(name, '') === '') return false;
  setLibrary({
    ...library.value,
    presets: library.value.presets.map((p) => (p.id === id ? { ...p, name: cleanName(name, p.name), updatedAt: Date.now() } : p)),
  });
  return true;
}

export function duplicatePreset(id: string): Preset | null {
  const lib = library.value;
  const index = lib.presets.findIndex((p) => p.id === id);
  if (index < 0 || lib.presets.length >= MAX_PRESETS) return null;
  const src = lib.presets[index]!;
  const copy: Preset = { ...src, id: newId('p-'), name: cleanName(withSuffix(src.name, ' (copy)'), src.name), updatedAt: Date.now() };
  const presets = [...lib.presets];
  presets.splice(index + 1, 0, copy);
  setLibrary({ ...lib, presets });
  return copy;
}

export function deletePreset(id: string): void {
  setLibrary({ ...library.value, presets: library.value.presets.filter((p) => p.id !== id) });
}

export function recallPreset(id: string): boolean {
  const p = library.value.presets.find((x) => x.id === id);
  if (!p) return false;
  settings.value = applySession(settings.value, p.session, known());
  return true;
}

// ---------- Shared links ----------

export type ImportResult = { ok: true; id: string; existing: boolean } | { ok: false; reason: string };

/** A theka of yours with the same bols and vibhags, if there is one. */
export function sameUserTheka(theka: Pick<UserTheka, 'notation' | 'markers' | 'ending'>): UserTheka | undefined {
  const notation = normalizeNotation(theka.notation);
  // The same bols with another ending (or none) is a different theka to play.
  const ending = (t: Pick<UserTheka, 'ending'>) => (t.ending ? `${normalizeNotation(t.ending.notation)}/${t.ending.every}` : '');
  return library.value.thekas.find((t) => t.notation === notation && t.markers.join(' ') === theka.markers.join(' ') && ending(t) === ending(theka));
}

/** Adds a shared theka to your thekas, or finds the copy you already have. */
export function importSharedTheka(theka: UserTheka): ImportResult {
  const same = sameUserTheka(theka);
  if (same) return { ok: true, id: same.id, existing: true };
  const id = saveUserTheka({
    name: theka.name,
    taal: theka.taal,
    notation: theka.notation,
    markers: theka.markers,
    defaultTempo: theka.defaultTempo,
    ...(theka.ending ? { ending: theka.ending } : {}),
  });
  return id ? { ok: true, id, existing: false } : { ok: false, reason: `You already have ${MAX_USER_THEKAS} thekas, the most there is room for. Delete one first.` };
}

/** Adds a shared preset (and the theka it plays, if it brings one). */
export function importSharedPreset(preset: Preset, theka: UserTheka | null): ImportResult {
  if (library.value.presets.length >= MAX_PRESETS) {
    return { ok: false, reason: `You already have ${MAX_PRESETS} presets, the most there is room for. Delete one first.` };
  }
  let session = preset.session;
  if (theka) {
    const added = importSharedTheka(theka);
    if (!added.ok) return added;
    session = { ...session, tabla: { ...session.tabla, thekaId: added.id } };
  }
  const lib = library.value;
  const entry: Preset = { id: newId('p-'), name: cleanName(preset.name, 'Shared preset'), session, updatedAt: Date.now() };
  setLibrary({ ...lib, presets: [...lib.presets, entry] });
  return { ok: true, id: entry.id, existing: false };
}

/** Replaces the whole library (restoring a backup). */
export function replaceLibrary(next: Library): void {
  setLibrary(next);
}

// ---------- Saving ----------

let timer: ReturnType<typeof setTimeout> | undefined;

function flush(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  const settingsOk = storage.write(SETTINGS_KEY, settings.peek());
  const libraryOk = storage.write(LIBRARY_KEY, library.peek());
  settingsSaved.value = settingsOk && libraryOk;
}

// Auto-save: every change is written shortly after the last one, and immediately when the app is
// hidden (it may never come back: iOS kills background apps without warning).
effect(() => {
  void settings.value;
  void library.value;
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(flush, SAVE_DELAY_MS);
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
}
