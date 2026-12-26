/**
 * The player's own library: presets (named snapshots of a whole session) and thekas they wrote.
 * Plain data with sanitizers, like settings: anything read back from storage or a backup file is
 * validated, and invalid entries are dropped with a reason instead of breaking the app.
 */

import { THEKAS, makeTheka, type Theka, type ThekaSpec } from '../music/tabla/catalog';
import { MAX_MATRAS, NotationError, parseEnding, parseTheka } from '../music/tabla/notation';
import { clampTempo } from '../music/tabla/tempo';
import { DEFAULT_SETTINGS, sanitizeSettings, type AppSettings } from './settings';

export const LIBRARY_VERSION = 1;
export const MAX_PRESETS = 50;
export const MAX_USER_THEKAS = 50;
export const MAX_NAME_LENGTH = 40;

/** What a preset recalls: everything musical, not display or audio-device preferences. */
export type Session = Pick<AppSettings, 'master' | 'pitch' | 'tanpura' | 'tabla'>;

export interface Preset {
  id: string;
  name: string;
  session: Session;
  updatedAt: number;
}

export interface UserTheka {
  /** Always starts with "u-" so it can never clash with the built-in ids. */
  id: string;
  name: string;
  taal: string;
  notation: string;
  markers: string[];
  defaultTempo: number;
  /** Optional ending variation: bols for the last matras, played every `every` cycles. */
  ending?: { notation: string; every: number };
  updatedAt: number;
}

export interface Library {
  version: number;
  presets: Preset[];
  thekas: UserTheka[];
}

export const EMPTY_LIBRARY: Library = { version: LIBRARY_VERSION, presets: [], thekas: [] };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * The first `max` UTF-16 units of `s`, one fewer if the cut would split a surrogate pair (an emoji
 * or other character outside the Basic Multilingual Plane), so the result is always valid text.
 */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const end = max > 0 && /[\uD800-\uDBFF]/.test(s[max - 1]!) ? max - 1 : max;
  return s.slice(0, end);
}

/** `name` with `suffix` added, shortening the name so the whole still fits the name limit. */
export function withSuffix(name: string, suffix: string): string {
  return `${clip(name, Math.max(0, MAX_NAME_LENGTH - suffix.length)).trimEnd()}${suffix}`;
}

export function cleanName(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? clip(v.replace(/\s+/g, ' ').trim(), MAX_NAME_LENGTH).trimEnd() : '';
  return s || fallback;
}

export function newId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}${rand}`;
}

export function sessionOf(s: AppSettings): Session {
  return { master: s.master, pitch: s.pitch, tanpura: s.tanpura, tabla: s.tabla };
}

/** Applies a preset's session to the current settings, keeping display and audio preferences. */
export function applySession(current: AppSettings, session: Session, knownTheka: (id: string) => boolean): AppSettings {
  return sanitizeSettings({ ...current, ...session }, knownTheka);
}

export function sanitizeSession(v: unknown, knownTheka: (id: string) => boolean): Session {
  const o = isObject(v) ? v : {};
  return sessionOf(sanitizeSettings({ ...DEFAULT_SETTINGS, master: o.master, pitch: o.pitch, tanpura: o.tanpura, tabla: o.tabla }, knownTheka));
}

/** Longest notation a user theka may have, after `normalizeNotation`. */
export const MAX_NOTATION_LENGTH = MAX_MATRAS * 40;

/**
 * Notation as it is stored: runs of spaces become one space and line breaks are kept, so it reads
 * the same (the parser treats any whitespace alike) and the length limit counts real content.
 */
export function normalizeNotation(notation: string): string {
  return notation.replace(/\s+/g, (m) => (m.includes('\n') ? '\n' : ' ')).trim();
}

/**
 * Why a user theka's notation can't be saved, or null if it can. The one check used by the editor,
 * by saving, and by loading and importing (via sanitizeUserTheka), so what saves also reloads.
 */
export function userThekaProblem(notation: string, markers: readonly string[], ending?: UserTheka['ending']): string | null {
  const n = normalizeNotation(notation);
  if (n.length > MAX_NOTATION_LENGTH) return `The bols are too long (at most ${MAX_NOTATION_LENGTH} characters)`;
  const e = ending && normalizeNotation(ending.notation);
  if (e && e.length > MAX_NOTATION_LENGTH) return `The ending is too long (at most ${MAX_NOTATION_LENGTH} characters)`;
  try {
    const parsed = parseTheka(n, [...markers]);
    if (ending) parseEnding(e ?? '', ending.every, parsed.matras.length);
    return null;
  } catch (e) {
    return e instanceof NotationError ? e.message : 'The notation could not be read.';
  }
}

/** A user theka as a playable Theka (throws NotationError if its notation is invalid). */
export function toTheka(t: UserTheka): Theka {
  const spec: ThekaSpec = {
    id: t.id,
    number: '',
    name: t.name,
    taal: t.taal,
    notation: t.notation,
    markers: t.markers,
    provenance: 'practice',
    defaultTempo: t.defaultTempo,
    note: 'Your own theka.',
    ...(t.ending ? { ending: t.ending } : {}),
  };
  return makeTheka(spec);
}

export interface Rejected {
  what: string;
  reason: string;
}

/** Validates one theka from storage or a file. Returns the theka, or why it was rejected. */
export function sanitizeUserTheka(v: unknown): UserTheka | Rejected {
  if (!isObject(v)) return { what: 'A theka', reason: 'it is not an object' };
  const name = cleanName(v.name, '');
  const what = name ? `Theka "${name}"` : 'A theka';
  if (!name) return { what, reason: 'it has no name' };
  if (typeof v.notation !== 'string') return { what, reason: 'its notation is missing' };
  // Check the raw length too, before any work on it: a huge string is refused outright.
  if (v.notation.length > MAX_NOTATION_LENGTH * 4) return { what, reason: 'its notation is too long' };
  if (!Array.isArray(v.markers) || !v.markers.every((m) => typeof m === 'string')) return { what, reason: 'its vibhag markers are missing' };
  const markers = v.markers.map((m: string) => m.trim());
  const ending = sanitizeEnding(v.ending);
  if (ending === 'bad') return { what, reason: 'its ending variation is not readable' };
  const problem = userThekaProblem(v.notation, markers, ending);
  if (problem) return { what, reason: problem.replace(/\.$/, '') };
  const theka: UserTheka = {
    id: typeof v.id === 'string' && /^u-[\w-]{1,64}$/.test(v.id) ? v.id : newId('u-'),
    name,
    taal: cleanName(v.taal, name),
    notation: normalizeNotation(v.notation),
    markers,
    defaultTempo: typeof v.defaultTempo === 'number' ? clampTempo(v.defaultTempo) : 100,
    ...(ending ? { ending } : {}),
    updatedAt: typeof v.updatedAt === 'number' && Number.isFinite(v.updatedAt) ? v.updatedAt : Date.now(),
  };
  try {
    toTheka(theka);
  } catch (e) {
    return { what, reason: e instanceof NotationError ? e.message : 'its notation could not be read' };
  }
  return theka;
}

/** A stored ending: undefined when there is none, "bad" when it can't be read. */
function sanitizeEnding(v: unknown): UserTheka['ending'] | 'bad' {
  if (v === undefined || v === null) return undefined;
  if (!isObject(v) || typeof v.notation !== 'string' || typeof v.every !== 'number') return 'bad';
  if (v.notation.length > MAX_NOTATION_LENGTH * 4) return 'bad';
  return { notation: normalizeNotation(v.notation), every: v.every };
}

export function isRejected(v: unknown): v is Rejected {
  return isObject(v) && typeof v.reason === 'string' && typeof v.what === 'string';
}

export function sanitizePreset(v: unknown, knownTheka: (id: string) => boolean): Preset | Rejected {
  if (!isObject(v)) return { what: 'A preset', reason: 'it is not an object' };
  const name = cleanName(v.name, '');
  const what = name ? `Preset "${name}"` : 'A preset';
  if (!name) return { what, reason: 'it has no name' };
  if (!isObject(v.session)) return { what, reason: 'it has no settings' };
  return {
    id: typeof v.id === 'string' && /^p-[\w-]{1,64}$/.test(v.id) ? v.id : newId('p-'),
    name,
    session: sanitizeSession(v.session, knownTheka),
    updatedAt: typeof v.updatedAt === 'number' && Number.isFinite(v.updatedAt) ? v.updatedAt : Date.now(),
  };
}

/** The theka id a raw preset asks for, if it names one. */
function presetThekaId(v: unknown): string | undefined {
  const tabla = isObject(v) && isObject(v.session) ? v.session.tabla : undefined;
  return isObject(tabla) && typeof tabla.thekaId === 'string' ? tabla.thekaId : undefined;
}

const BUILT_IN_IDS = new Set(THEKAS.map((t) => t.id));

/** A theka-id checker over the built-in catalog and the given user thekas. */
export function thekaChecker(thekas: readonly UserTheka[]): (id: string) => boolean {
  const own = new Set(thekas.map((t) => t.id));
  return (id) => BUILT_IN_IDS.has(id) || own.has(id);
}

/**
 * A valid library from anything. Thekas are checked first (presets may use them); duplicate ids
 * keep the first; anything over the limits is dropped. Rejections are returned for reporting.
 */
export function sanitizeLibrary(input: unknown): { library: Library; rejected: Rejected[] } {
  const o = isObject(input) ? input : {};
  const rejected: Rejected[] = [];
  const thekas: UserTheka[] = [];
  // Ids of thekas that were dropped: a preset that uses one is dropped too, not quietly moved to
  // the default theka.
  const dropped = new Set<string>();
  for (const raw of Array.isArray(o.thekas) ? o.thekas : []) {
    const t = sanitizeUserTheka(raw);
    if (isRejected(t)) {
      rejected.push(t);
      if (isObject(raw) && typeof raw.id === 'string') dropped.add(raw.id);
    } else if (thekas.length >= MAX_USER_THEKAS) {
      rejected.push({ what: `Theka "${t.name}"`, reason: `only ${MAX_USER_THEKAS} thekas fit` });
      dropped.add(t.id);
    } else if (!thekas.some((x) => x.id === t.id)) thekas.push(t);
  }
  const known = thekaChecker(thekas);
  const presets: Preset[] = [];
  for (const raw of Array.isArray(o.presets) ? o.presets : []) {
    const thekaId = presetThekaId(raw);
    const p = sanitizePreset(raw, known);
    if (isRejected(p)) rejected.push(p);
    else if (thekaId !== undefined && dropped.has(thekaId) && !known(thekaId)) rejected.push({ what: `Preset "${p.name}"`, reason: "its theka was skipped" });
    else if (presets.length >= MAX_PRESETS) rejected.push({ what: `Preset "${p.name}"`, reason: `only ${MAX_PRESETS} presets fit` });
    else if (!presets.some((x) => x.id === p.id)) presets.push(p);
  }
  return { library: { version: LIBRARY_VERSION, presets, thekas }, rejected };
}

function starter(n: number, name: string, tonic: number, thekaId: string, tempo: number, tanpura: Partial<AppSettings['tanpura']> = {}): Preset {
  const d = DEFAULT_SETTINGS;
  return {
    id: `p-starter-${n}`,
    name,
    session: {
      master: d.master,
      pitch: { ...d.pitch, tonic },
      tanpura: { ...d.tanpura, ...tanpura },
      tabla: { ...d.tabla, thekaId, tempo },
    },
    updatedAt: 0,
  };
}

/** Ten starting presets, so the list is useful on day one. They can be edited or deleted. */
export function starterPresets(): Preset[] {
  return [
    starter(1, 'Teentaal madhya · C#', 49, 't00', 120),
    starter(2, 'Teentaal drut · C#', 49, 't00', 280),
    starter(3, 'Vilambit Ektaal · C#', 49, 't30', 24),
    starter(4, 'Jhaptaal · D', 50, 't40', 110),
    starter(5, 'Rupak · D', 50, 't20', 100),
    starter(6, 'Keherwa · G#', 56, 't60', 160, { firstString: 'ma' }),
    starter(7, 'Dadra · A', 57, 't72', 150),
    starter(8, 'Tilwada · B', 59, 't06', 40),
    starter(9, 'Deepchandi · C', 60, 't10', 90),
    starter(10, 'Carnatic drone · D', 50, 't00', 100, { style: 'carnatic' }),
  ];
}
