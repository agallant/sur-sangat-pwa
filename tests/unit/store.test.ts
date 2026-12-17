import { describe, expect, it } from 'vitest';
import { MAX_NAME_LENGTH, cleanName, clip, sanitizeLibrary, withSuffix } from '../../src/state/library';
import { duplicatePreset, findTheka, library, renamePreset, savePreset, saveUserTheka, userThekas } from '../../src/state/store';

const keherwa = { name: 'Mine', taal: 'Keherwa', notation: 'Dha Ge Na Ti | Na Ka Dhi Na', markers: ['X', '0'], defaultTempo: 140 };

describe('store: your thekas', () => {
  it('saves only what will reload: spacing is normalized, too-long notation is refused', () => {
    const id = saveUserTheka({ ...keherwa, notation: 'Dha' + ' '.repeat(5200) + 'Na', markers: ['X'] })!;
    const saved = library.peek().thekas.find((t) => t.id === id)!;
    expect(saved.notation).toBe('Dha Na');
    // What was saved comes back on reload.
    expect(sanitizeLibrary(JSON.parse(JSON.stringify(library.peek()))).library.thekas.map((t) => t.id)).toContain(id);
    const long = Array.from({ length: 128 }, () => 'TiRaKiTaTiRaKiTaTiRaKiTaTiRaKiTaTiRaKiTaTiRa').join(' ');
    expect(() => saveUserTheka({ ...keherwa, notation: long, markers: ['X'] })).toThrow(/too long/);
  });

  it('keeps an unchanged theka the same object when presets change, so playback is not reset', () => {
    const id = saveUserTheka(keherwa)!;
    const before = findTheka(id);
    const preset = savePreset('Stable')!;
    renamePreset(preset.id, 'Stable 2');
    expect(findTheka(id)).toBe(before);
    expect(userThekas.value.find((t) => t.id === id)).toBe(before);
    // Editing the theka itself gives a new one.
    saveUserTheka({ ...keherwa, id, defaultTempo: 150 });
    expect(findTheka(id)).not.toBe(before);
  });
});

describe('store: presets', () => {
  it('refuses a blank name on rename and keeps the old one', () => {
    const preset = savePreset('Named')!;
    expect(renamePreset(preset.id, '   ')).toBe(false);
    expect(library.peek().presets.find((p) => p.id === preset.id)!.name).toBe('Named');
    expect(renamePreset(preset.id, ' New ')).toBe(true);
    expect(library.peek().presets.find((p) => p.id === preset.id)!.name).toBe('New');
  });

  it('keeps the copy suffix on a long name, within the name limit', () => {
    const long = 'W'.repeat(MAX_NAME_LENGTH);
    expect(withSuffix(long, ' (mine)')).toBe(`${'W'.repeat(MAX_NAME_LENGTH - 7)} (mine)`);
    expect(withSuffix('Teen 1', ' (mine)')).toBe('Teen 1 (mine)');
    const copy = duplicatePreset(savePreset(long)!.id)!;
    expect(copy.name).toHaveLength(MAX_NAME_LENGTH);
    expect(copy.name.endsWith(' (copy)')).toBe(true);
  });

  it('never cuts an emoji in half when shortening a name', () => {
    const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
    expect(clip('ab🥁', 3)).toBe('ab');
    expect(clip('ab🥁', 4)).toBe('ab🥁');
    for (let n = 28; n <= 40; n++) {
      const name = `${'A'.repeat(n)}🥁B`;
      for (const out of [withSuffix(name, ' (mine)'), withSuffix(name, ' (copy)'), cleanName(name, 'x')]) {
        expect(wellFormed(out), JSON.stringify(out)).toBe(true);
        expect(out.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      }
    }
    expect(withSuffix(`${'A'.repeat(32)}🥁B`, ' (mine)')).toBe(`${'A'.repeat(32)} (mine)`);
  });
});
