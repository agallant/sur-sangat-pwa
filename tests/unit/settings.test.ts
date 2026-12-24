import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/state/settings';
import { JsonStore, type KeyValueStore } from '../../src/services/storage/localStore';

describe('sanitizeSettings', () => {
  it('returns defaults for garbage', () => {
    for (const bad of [undefined, null, 42, 'x', [], { master: 'loud' }]) {
      expect(sanitizeSettings(bad)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('keeps valid fields and repairs invalid ones', () => {
    const s = sanitizeSettings({
      master: { volume: 150, muted: true },
      display: { layout: 'studio', motion: 'sideways', keepAwake: 'on' },
      audio: { latency: 'interactive', pauseWhenHidden: 'yes' },
      pitch: { tonic: 30, cents: 12.4, referenceA4: 600, temperament: 'pythagorean' },
    });
    expect(s.master).toEqual({ volume: 100, muted: true });
    expect(s.display).toEqual({ layout: 'studio', motion: 'system', keepAwake: true, script: 'latin' });
    expect(s.pitch).toEqual({ tonic: 45, cents: 12, referenceA4: 466, temperament: 'just' });
    expect(s.audio).toEqual({ latency: 'interactive', pauseWhenHidden: false });
  });

  it('keeps the tuning and keep-awake choices', () => {
    const s = sanitizeSettings({ pitch: { tonic: 71, cents: 0, referenceA4: 432, temperament: 'equal' }, display: { keepAwake: false } });
    expect(s.pitch).toEqual({ tonic: 71, cents: 0, referenceA4: 432, temperament: 'equal' });
    expect(s.display.keepAwake).toBe(false);
  });

  it('reads settings saved before the tuning options existed', () => {
    const s = sanitizeSettings({ pitch: { tonic: 50, cents: -3 } });
    expect(s.pitch).toEqual({ tonic: 50, cents: -3, referenceA4: 440, temperament: 'just' });
    expect(s.display.keepAwake).toBe(true);
  });

  it('round-trips through JSON unchanged', () => {
    const s = sanitizeSettings({ master: { volume: 33, muted: false } });
    expect(sanitizeSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe('JsonStore', () => {
  it('survives storage that throws', () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const store = new JsonStore(broken);
    expect(store.read('k')).toBeUndefined();
    expect(store.write('k', 1)).toBe(false);
    expect(() => store.remove('k')).not.toThrow();
  });

  it('reads back what it wrote and ignores corrupt JSON', () => {
    const map = new Map<string, string>();
    const mem: KeyValueStore = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
    };
    const store = new JsonStore(mem);
    expect(store.write('a', { x: 1 })).toBe(true);
    expect(store.read('a')).toEqual({ x: 1 });
    map.set('b', '{not json');
    expect(store.read('b')).toBeUndefined();
  });

  it('reports unavailable storage', () => {
    expect(new JsonStore(null).available).toBe(false);
    expect(new JsonStore(null).write('k', 1)).toBe(false);
  });
});
