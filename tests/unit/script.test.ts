import { describe, expect, it } from 'vitest';
import { KNOWN_BOLS } from '../../src/music/tabla/bols';
import { THEKA_SPECS } from '../../src/music/tabla/catalog';
import { matraText, swaraLabel, swaraParts, swaraText, taalLang, taalText } from '../../src/music/script';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/state/settings';

describe('Devanagari', () => {
  it('writes every bol the notation knows', () => {
    for (const bol of KNOWN_BOLS) expect(matraText([bol], 'devanagari'), bol).toMatch(/^[\u0900-\u097F]+$/);
  });

  it('writes matras as players do: TiRaKiTa as तिरकिट, rests as ऽ', () => {
    expect(matraText(['Ti', 'Ra', 'Ki', 'Ta'], 'devanagari')).toBe('तिरकिट');
    expect(matraText(['Dha', 'Ge'], 'devanagari')).toBe('धागे');
    expect(matraText(['Ta'], 'devanagari')).toBe('ता');
    expect(matraText([null, 'Dhin'], 'devanagari')).toBe('ऽ-धिं');
    expect(matraText([null], 'devanagari')).toBe('ऽ');
    // Latin stays as it was.
    expect(matraText(['Ti', 'Ra', 'Ki', 'Ta'])).toBe('TiRaKiTa');
    expect(matraText([null, 'Dhin'])).toBe('S-Dhin');
  });

  it('names swaras and every built-in taal, and leaves a name it does not know as written', () => {
    expect(['Sa', 'Re', 'Ga', 'Ma', 'Pa', 'Dha', 'Ni'].map((s) => swaraText(s, 'devanagari')).join(' ')).toBe('सा रे ग म प ध नि');
    expect(swaraLabel('Pa (low)', 'devanagari')).toBe('प (low)');
    expect(swaraLabel('Off', 'devanagari')).toBe('Off');
    for (const t of new Set(THEKA_SPECS.map((s) => s.taal))) expect(taalText(t, 'devanagari'), t).toMatch(/^[\u0900-\u097F ]+$/);
    expect(taalText('My own taal', 'devanagari')).toBe('My own taal');
    expect(taalText('Teentaal')).toBe('Teentaal');
    // A player may name a taal anything: names that are object properties stay as written too.
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(taalText(name, 'devanagari')).toBe(name);
      expect(swaraText(name, 'devanagari')).toBe(name);
      expect(taalLang(name, 'devanagari')).toBeUndefined();
    }
  });

  it('marks as Hindi only what it writes in Devanagari', () => {
    expect(taalLang('Teentaal', 'devanagari')).toBe('hi');
    expect(taalLang('My own taal', 'devanagari')).toBeUndefined();
    expect(taalLang('Teentaal', 'latin')).toBeUndefined();
    expect(swaraParts('Pa (low)', 'devanagari')).toEqual({ swara: 'प', rest: ' (low)', lang: 'hi' });
    expect(swaraParts('Off', 'devanagari')).toEqual({ swara: '', rest: 'Off', lang: undefined });
    expect(swaraParts('Pa (low)', 'latin')).toEqual({ swara: '', rest: 'Pa (low)', lang: undefined });
  });

  it('is off by default and kept through a reload', () => {
    expect(DEFAULT_SETTINGS.display.script).toBe('latin');
    const saved = { ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, script: 'devanagari' } };
    expect(sanitizeSettings(JSON.parse(JSON.stringify(saved))).display.script).toBe('devanagari');
    expect(sanitizeSettings({ ...saved, display: { script: 'klingon' } }).display.script).toBe('latin');
  });
});
