import { describe, expect, it } from 'vitest';
import { sanitizeLibrary } from '../../src/state/library';
import { findTheka, library, renamePreset, savePreset, saveUserTheka, userThekas } from '../../src/state/store';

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
});
