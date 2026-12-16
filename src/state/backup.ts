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
  if (text.length > MAX_IMPORT_BYTES) throw new ImportError('The file is too large to be a SurSangat backup.');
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
  let addedThekas = 0;
  for (const t of incoming.thekas) {
    const same = thekas.find((x) => x.id === t.id);
    if (same && same.notation === t.notation && same.name === t.name && same.markers.join(' ') === t.markers.join(' ')) continue;
    if (thekas.length >= MAX_USER_THEKAS) {
      rejected.push({ what: `Theka "${t.name}"`, reason: `only ${MAX_USER_THEKAS} thekas fit` });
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

/** A one-line summary of what an import skipped, for the UI. */
export function describeRejected(rejected: Rejected[]): string[] {
  return rejected.map((r) => `${r.what} was skipped: ${r.reason}.`);
}
