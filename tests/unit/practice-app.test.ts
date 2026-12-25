import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/app/engine', () => ({
  engineState: signal({ playing: new Set<string>() }),
  tabla: { onHeard: () => () => {} },
}));

/** A localStorage whose writes to the practice log fail, as in private browsing or full storage. */
function storageFailingLog(items: Record<string, string>): Storage {
  const map = new Map(Object.entries(items));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (k === 'sursangat:practice') throw new DOMException('full', 'QuotaExceededError');
      map.set(k, v);
    },
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

describe('practice app module', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('starts, with the save warning, when a recovered copy cannot be written to the log', async () => {
    const copy = { start: Date.UTC(2026, 0, 5, 9), seconds: 600, thekas: ['Rupak'], tempoMin: 80, tempoMax: 80 };
    vi.stubGlobal('localStorage', storageFailingLog({ 'sursangat:practice-pending': JSON.stringify([copy]) }));
    const app = await import('../../src/app/practice');
    expect(app.practiceSaved.value).toBe(false);
    expect(app.practiceLog.value).toEqual([copy]);
  });
});
