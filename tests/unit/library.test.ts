import { describe, expect, it } from 'vitest';
import { ImportError, MAX_LISTED_REJECTIONS, describeRejected, makeBackup, makeThekaFile, mergeLibraries, parseImport } from '../../src/state/backup';
import {
  MAX_NOTATION_LENGTH,
  MAX_PRESETS,
  MAX_USER_THEKAS,
  applySession,
  isRejected,
  sanitizeLibrary,
  sanitizePreset,
  sanitizeUserTheka,
  sessionOf,
  starterPresets,
  thekaChecker,
  toTheka,
  userThekaProblem,
  type Library,
  type UserTheka,
} from '../../src/state/library';
import { DEFAULT_SETTINGS } from '../../src/state/settings';

const myTheka: UserTheka = {
  id: 'u-abc',
  name: 'My Keherwa',
  taal: 'Keherwa',
  notation: 'Dha Ge Na Ti^ | Na Ka Dhi Na',
  markers: ['X', '0'],
  defaultTempo: 140,
  updatedAt: 1,
};

const builtIn = thekaChecker([]);

describe('user thekas with an ending variation', () => {
  it('keeps a valid ending through a reload and plays it', () => {
    const withEnding = { ...myTheka, ending: { notation: 'TiRaKiTa   Dha', every: 4 } };
    const back = sanitizeUserTheka(JSON.parse(JSON.stringify(withEnding)));
    if (isRejected(back)) throw new Error(back.reason);
    expect(back.ending).toEqual({ notation: 'TiRaKiTa Dha', every: 4 });
    expect(toTheka(back).parsed.ending!.matras).toHaveLength(2);
  });

  it('refuses a theka whose ending cannot play, with the reason', () => {
    const bad = sanitizeUserTheka({ ...myTheka, ending: { notation: 'Dha Zap', every: 2 } });
    expect(isRejected(bad) && bad.reason).toMatch(/Unknown bol "Zap"/);
    const garbled = sanitizeUserTheka({ ...myTheka, ending: 'Dha' });
    expect(isRejected(garbled) && garbled.reason).toMatch(/ending variation is not readable/);
    expect(userThekaProblem(myTheka.notation, myTheka.markers, { notation: 'Dha', every: 5 })).toMatch(/every 1, 2, 4 or 8/);
  });
});

describe('starter presets', () => {
  it('gives ten valid presets that use built-in thekas', () => {
    const presets = starterPresets();
    expect(presets).toHaveLength(10);
    expect(new Set(presets.map((p) => p.id)).size).toBe(10);
    for (const p of presets) {
      const clean = sanitizePreset(p, builtIn);
      expect(isRejected(clean)).toBe(false);
      expect(clean).toMatchObject({ id: p.id, name: p.name, session: p.session });
    }
  });
});

describe('user thekas', () => {
  it('accept valid notation and become playable', () => {
    const t = sanitizeUserTheka(myTheka);
    expect(t).toEqual(myTheka);
    expect(toTheka(myTheka).parsed.matras).toHaveLength(8);
  });

  it('are rejected with the parser’s reason when the notation is wrong', () => {
    const t = sanitizeUserTheka({ ...myTheka, notation: 'Dha Xyz | Na' });
    expect(isRejected(t) && t.reason).toMatch(/Unknown bol "Xyz"/);
    expect(isRejected(sanitizeUserTheka({ ...myTheka, name: '  ' }))).toBe(true);
    expect(isRejected(sanitizeUserTheka({ ...myTheka, markers: 'X 0' }))).toBe(true);
    expect(isRejected(sanitizeUserTheka(null))).toBe(true);
  });

  it('use one rule for editing, saving and loading: spacing never makes a theka too long', () => {
    const spaced = { ...myTheka, notation: 'Dha' + ' '.repeat(5200) + 'Na', markers: ['X'] };
    expect(userThekaProblem(spaced.notation, spaced.markers)).toBeNull();
    // The ending too.
    expect(userThekaProblem(myTheka.notation, myTheka.markers, { notation: 'Dha' + ' '.repeat(MAX_NOTATION_LENGTH + 10) + 'Na', every: 1 })).toBeNull();
    const t = sanitizeUserTheka(spaced);
    expect(isRejected(t)).toBe(false);
    expect((t as UserTheka).notation).toBe('Dha Na');
    const long = Array.from({ length: 128 }, () => 'TiRaKiTaTiRaKiTaTiRaKiTaTiRaKiTaTiRaKiTaTiRa').join(' ');
    expect(long.length).toBeGreaterThan(MAX_NOTATION_LENGTH);
    expect(userThekaProblem(long, ['X'])).toMatch(/too long/);
    expect(isRejected(sanitizeUserTheka({ ...myTheka, notation: long, markers: ['X'] }))).toBe(true);
  });

  it('never take a built-in id, and get a fresh id if theirs is malformed', () => {
    const t = sanitizeUserTheka({ ...myTheka, id: 't00' });
    expect(isRejected(t)).toBe(false);
    expect((t as UserTheka).id).toMatch(/^u-/);
    expect((t as UserTheka).id).not.toBe('t00');
  });
});

describe('library sanitizing', () => {
  it('keeps valid entries, drops invalid ones with reasons, and resolves own thekas', () => {
    const { library, rejected } = sanitizeLibrary({
      thekas: [myTheka, { name: 'Broken', notation: 'Q', markers: ['X'] }],
      presets: [
        { id: 'p-1', name: 'Mine', session: { tabla: { thekaId: 'u-abc', tempo: 150 } } },
        { id: 'p-2', name: 'Lost theka', session: { tabla: { thekaId: 'u-gone' } } },
        { name: '' },
      ],
    });
    expect(library.thekas.map((t) => t.id)).toEqual(['u-abc']);
    expect(library.presets.map((p) => p.session.tabla.thekaId)).toEqual(['u-abc', 't00']);
    expect(library.presets[0]!.session.tabla.tempo).toBe(150);
    expect(rejected.map((r) => r.what)).toEqual(['Theka "Broken"', 'A preset']);
  });

  it('enforces the preset limit and removes duplicate ids', () => {
    const many = Array.from({ length: MAX_PRESETS + 3 }, (_, i) => ({ id: `p-${i % (MAX_PRESETS + 2)}`, name: `P${i}`, session: {} }));
    const { library, rejected } = sanitizeLibrary({ presets: many });
    expect(library.presets).toHaveLength(MAX_PRESETS);
    expect(rejected.length).toBeGreaterThan(0);
    expect(sanitizeLibrary('nonsense').library).toEqual({ version: 1, presets: [], thekas: [] });
  });
});

describe('sessions', () => {
  it('recall everything musical but keep display and audio preferences', () => {
    const current = { ...DEFAULT_SETTINGS, display: { layout: 'studio' as const, motion: 'reduce' as const, keepAwake: false, script: 'devanagari' as const } };
    const preset = starterPresets()[3]!; // Jhaptaal · D
    const next = applySession(current, preset.session, builtIn);
    expect(next.tabla.thekaId).toBe('t40');
    expect(next.pitch.tonic).toBe(50);
    expect(next.display).toEqual(current.display);
    expect(sessionOf(next)).toEqual(preset.session);
  });
});

describe('backup files', () => {
  const lib: Library = { version: 1, thekas: [myTheka], presets: [{ id: 'p-x', name: 'With mine', session: { ...sessionOf(DEFAULT_SETTINGS), tabla: { ...DEFAULT_SETTINGS.tabla, thekaId: 'u-abc' } }, updatedAt: 5 }] };

  it('round-trips a full backup', () => {
    const settings = { ...DEFAULT_SETTINGS, tabla: { ...DEFAULT_SETTINGS.tabla, thekaId: 'u-abc' } };
    const file = JSON.stringify(makeBackup(settings, lib, new Date('2026-01-02T00:00:00Z')));
    const parsed = parseImport(file);
    expect(parsed.kind).toBe('backup');
    expect(parsed.library).toEqual(lib);
    expect(parsed.settings).toEqual(settings);
    expect(parsed.rejected).toEqual([]);
  });

  it('reads a theka-only file', () => {
    const parsed = parseImport(JSON.stringify(makeThekaFile([myTheka])));
    expect(parsed.kind).toBe('thekas');
    expect(parsed.settings).toBeNull();
    expect(parsed.library.thekas).toEqual([myTheka]);
  });

  it('refuses files that are not SurSangat backups, or from a newer version', () => {
    expect(() => parseImport('not json')).toThrow(ImportError);
    expect(() => parseImport('[]')).toThrow(/isn't a SurSangat backup/);
    expect(() => parseImport(JSON.stringify({ app: 'other', kind: 'backup', version: 1 }))).toThrow(/isn't a SurSangat backup/);
    expect(() => parseImport(JSON.stringify({ app: 'sursangat', kind: 'backup', version: 99, thekas: [] }))).toThrow(/newer version/);
    expect(() => parseImport('x'.repeat(3 * 1024 * 1024))).toThrow(/too large/);
  });

  it('reports bad entries in an otherwise good file', () => {
    const parsed = parseImport(JSON.stringify({ app: 'sursangat', kind: 'thekas', version: 1, thekas: [myTheka, { name: 'Bad', notation: 'Dha', markers: ['0', 'X'] }] }));
    expect(parsed.library.thekas).toHaveLength(1);
    expect(parsed.rejected).toHaveLength(1);
  });

  it('merges without overwriting: clashing ids get new ones, and presets follow their theka', () => {
    const changed: UserTheka = { ...myTheka, notation: 'Dha Dha | Na Na' };
    const incoming: Library = { version: 1, thekas: [changed], presets: [{ ...lib.presets[0]!, name: 'Imported' }] };
    const { library, added } = mergeLibraries(lib, incoming);
    expect(added).toEqual({ presets: 1, thekas: 1 });
    expect(library.thekas).toHaveLength(2);
    const newId = library.thekas[1]!.id;
    expect(newId).not.toBe('u-abc');
    const imported = library.presets.find((p) => p.name === 'Imported')!;
    expect(imported.id).not.toBe('p-x');
    expect(imported.session.tabla.thekaId).toBe(newId);
  });

  it('keeps an imported theka whose suggested tempo or taal changed, under a new id', () => {
    for (const change of [{ defaultTempo: 120 }, { taal: 'Other' }]) {
      const { library, added } = mergeLibraries(lib, { version: 1, thekas: [{ ...myTheka, ...change }], presets: [] });
      expect(added.thekas).toBe(1);
      expect(library.thekas[1]).toMatchObject(change);
      expect(library.thekas[1]!.id).not.toBe('u-abc');
    }
  });

  it('skips presets whose theka did not fit, and says why', () => {
    const full: Library = {
      version: 1,
      presets: [],
      thekas: Array.from({ length: MAX_USER_THEKAS }, (_, i) => ({ ...myTheka, id: `u-full${i}` })),
    };
    const incoming: Library = { version: 1, thekas: [{ ...myTheka, id: 'u-new' }], presets: [{ ...lib.presets[0]!, id: 'p-new', session: { ...lib.presets[0]!.session, tabla: { ...lib.presets[0]!.session.tabla, thekaId: 'u-new' } } }] };
    const { library, added, rejected } = mergeLibraries(full, incoming);
    expect(added).toEqual({ presets: 0, thekas: 0 });
    expect(library.presets).toHaveLength(0);
    expect(rejected.map((r) => r.what)).toEqual(['Theka "My Keherwa"', 'Preset "With mine"']);
  });

  it('drops a preset whose theka a loaded file had to drop, rather than moving it to Teen 1', () => {
    const usesTheka = (id: string, presetId: string) => ({
      ...lib.presets[0]!,
      id: presetId,
      session: { ...lib.presets[0]!.session, tabla: { ...lib.presets[0]!.session.tabla, thekaId: id } },
    });
    const { library, rejected } = sanitizeLibrary({
      version: 1,
      thekas: [
        ...Array.from({ length: MAX_USER_THEKAS + 1 }, (_, i) => ({ ...myTheka, id: `u-${i}` })),
        { ...myTheka, id: 'u-bad', notation: 'Xyz' },
      ],
      presets: [usesTheka(`u-${MAX_USER_THEKAS}`, 'p-over'), usesTheka('u-bad', 'p-bad'), usesTheka('u-0', 'p-ok'), usesTheka('u-gone', 'p-gone')],
    });
    expect(library.thekas).toHaveLength(MAX_USER_THEKAS);
    expect(library.presets.map((p) => [p.id, p.session.tabla.thekaId])).toEqual([
      ['p-ok', 'u-0'],
      // A theka the file never had falls back to the default, as for saved settings.
      ['p-gone', DEFAULT_SETTINGS.tabla.thekaId],
    ]);
    expect(rejected.filter((r) => r.what.startsWith('Preset')).map((r) => r.reason)).toEqual(['its theka was skipped', 'its theka was skipped']);
  });

  it('lists a bounded number of skipped entries and counts the rest', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ what: `Theka ${i}`, reason: 'bad' }));
    const lines = describeRejected(many);
    expect(lines).toHaveLength(MAX_LISTED_REJECTIONS + 1);
    expect(lines.at(-1)).toBe(`${1000 - MAX_LISTED_REJECTIONS} more entries were skipped.`);
  });

  it('skips identical thekas when merging', () => {
    const { library, added } = mergeLibraries(lib, { version: 1, thekas: [myTheka], presets: [] });
    expect(added.thekas).toBe(0);
    expect(library.thekas).toHaveLength(1);
  });
});
