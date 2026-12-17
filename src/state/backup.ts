/**
 * Backup files: everything the player would hate to lose (settings, presets, their thekas) as one
 * JSON file, and a smaller file with just thekas for sharing. Import validates every entry and
 * reports what it skipped and why; nothing invalid reaches the app.
 */

import {
  MAX_PRESETS,
  MAX_USER_THEKAS,
  newId,
  sanitizeLibrary,
  thekaChecker,
  type Library,
  type Preset,
  type Rejected,
  type UserTheka,
} from './library';
import { sanitizeSettings, type AppSettings } from './settings';

export const BACKUP_APP = 'sursangat';
export const BACKUP_VERSION = 1;
/** Files larger than this are refused before parsing (a full backup is a few hundred KB at most). */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const TOO_LARGE = 'The file is too large to be a SurSangat backup.';

export type BackupKind = 'backup' | 'thekas';

export interface BackupFile {
  app: typeof BACKUP_APP;
  kind: BackupKind;
  version: number;
  exportedAt: string;
  settings?: AppSettings;
  presets?: Preset[];
  thekas: UserTheka[];
}

export function makeBackup(settings: AppSettings, library: Library, now = new Date()): BackupFile {
  return {
    app: BACKUP_APP,
    kind: 'backup',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    settings,
    presets: library.presets,
    thekas: library.thekas,
  };
}

export function makeThekaFile(thekas: UserTheka[], now = new Date()): BackupFile {
  return { app: BACKUP_APP, kind: 'thekas', version: BACKUP_VERSION, exportedAt: now.toISOString(), thekas };
}

export interface ParsedImport {
  kind: BackupKind;
  /** Settings from a full backup (validated against the file's own thekas). */
  settings: AppSettings | null;
  library: Library;
  rejected: Rejected[];
}

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

/** Reads a backup or theka file. Throws ImportError if it isn't one at all. */
export function parseImport(text: string): ParsedImport {
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError(TOO_LARGE);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("The file isn't valid JSON.");
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new ImportError("The file isn't a SurSangat backup.");
  const o = data as Record<string, unknown>;
  if (o.app !== BACKUP_APP) throw new ImportError("The file isn't a SurSangat backup.");
  if (o.kind !== 'backup' && o.kind !== 'thekas') throw new ImportError('Unknown kind of SurSangat file.');
  if (typeof o.version !== 'number' || o.version > BACKUP_VERSION) {
    throw new ImportError('This file comes from a newer version of SurSangat. Update the app and try again.');
  }
  const { library, rejected } = sanitizeLibrary({ presets: o.kind === 'backup' ? o.presets : [], thekas: o.thekas });
  const settings = o.kind === 'backup' && o.settings !== undefined ? sanitizeSettings(o.settings, thekaChecker(library.thekas)) : null;
  return { kind: o.kind, settings, library, rejected };
}

/**
 * Adds imported presets and thekas to the current library. An imported entry whose id is already
 * taken gets a new id (presets that use a renamed theka follow it), so nothing is overwritten.
 * Entries over the limits are reported, not added.
 */
export function mergeLibraries(current: Library, incoming: Library): { library: Library; added: { presets: number; thekas: number }; rejected: Rejected[] } {
  const rejected: Rejected[] = [];
  const thekas = [...current.thekas];
  const remap = new Map<string, string>();
  /** Incoming thekas that didn't fit: presets that use them are skipped too. */
  const skipped = new Map<string, string>();
  let addedThekas = 0;
  for (const t of incoming.thekas) {
    const same = thekas.find((x) => x.id === t.id);
    if (same && sameTheka(same, t)) continue;
    if (thekas.length >= MAX_USER_THEKAS) {
      rejected.push({ what: `Theka "${t.name}"`, reason: `only ${MAX_USER_THEKAS} thekas fit` });
      skipped.set(t.id, t.name);
      continue;
    }
    const id = same ? newId('u-') : t.id;
    if (id !== t.id) remap.set(t.id, id);
    thekas.push({ ...t, id });
    addedThekas += 1;
  }
  const presets = [...current.presets];
  let addedPresets = 0;
  for (const p of incoming.presets) {
    const missing = skipped.get(p.session.tabla.thekaId);
    if (missing !== undefined) {
      rejected.push({ what: `Preset "${p.name}"`, reason: `its theka "${missing}" didn't fit` });
      continue;
    }
    if (presets.length >= MAX_PRESETS) {
      rejected.push({ what: `Preset "${p.name}"`, reason: `only ${MAX_PRESETS} presets fit` });
      continue;
    }
    const thekaId = remap.get(p.session.tabla.thekaId) ?? p.session.tabla.thekaId;
    const id = presets.some((x) => x.id === p.id) ? newId('p-') : p.id;
    presets.push({ ...p, id, session: { ...p.session, tabla: { ...p.session.tabla, thekaId } } });
    addedPresets += 1;
  }
  return { library: { ...current, presets, thekas }, added: { presets: addedPresets, thekas: addedThekas }, rejected };
}

/** Two thekas that would play and show the same (then an import keeps the one already here). */
function sameTheka(a: UserTheka, b: UserTheka): boolean {
  return (
    a.name === b.name &&
    a.taal === b.taal &&
    a.notation === b.notation &&
    a.markers.join(' ') === b.markers.join(' ') &&
    a.defaultTempo === b.defaultTempo
  );
}

/** Most skipped entries listed one by one; the rest are counted. */
export const MAX_LISTED_REJECTIONS = 20;

/**
 * What an import skipped, one line each, for the UI. A file can hold any number of bad entries,
 * so only the first MAX_LISTED_REJECTIONS are listed and the rest are summed up in one line.
 */
export function describeRejected(rejected: readonly Rejected[]): string[] {
  const lines = rejected.slice(0, MAX_LISTED_REJECTIONS).map((r) => `${r.what} was skipped: ${r.reason}.`);
  const more = rejected.length - MAX_LISTED_REJECTIONS;
  if (more > 0) lines.push(`${more} more ${more === 1 ? 'entry was' : 'entries were'} skipped.`);
  return lines;
}
