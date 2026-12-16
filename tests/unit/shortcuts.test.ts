import { describe, expect, it } from 'vitest';
import { SHORTCUTS, applySettingsShortcut, shortcutFor } from '../../src/app/shortcuts';
import { DEFAULT_SETTINGS } from '../../src/state/settings';
import { TEMPO_MAX, TEMPO_MIN } from '../../src/music/tabla/tempo';
import { TONIC_MAX_MIDI, TONIC_MIN_MIDI } from '../../src/music/tuning/pitch';

describe('shortcutFor', () => {
  it('maps the documented keys', () => {
    expect(shortcutFor({ key: ' ' })).toBe('play-pause');
    expect(shortcutFor({ key: 'Escape' })).toBe('stop-all');
    expect(shortcutFor({ key: 'm' })).toBe('mute');
    expect(shortcutFor({ key: 'M' })).toBe('mute');
    expect(shortcutFor({ key: '1' })).toBe('toggle-tanpura');
    expect(shortcutFor({ key: '2' })).toBe('toggle-tabla');
    expect(shortcutFor({ key: ']' })).toBe('tempo-up');
    expect(shortcutFor({ key: '{' })).toBe('tempo-down-coarse');
    expect(shortcutFor({ key: '.' })).toBe('pitch-up');
    expect(shortcutFor({ key: ',' })).toBe('pitch-down');
    expect(shortcutFor({ key: 'x' })).toBeNull();
  });

  it('every listed shortcut has a distinct action', () => {
    expect(new Set(SHORTCUTS.map((s) => s.action)).size).toBe(SHORTCUTS.length);
  });

  it('leaves typing and browser shortcuts alone', () => {
    expect(shortcutFor({ key: 'm', targetTag: 'INPUT' })).toBeNull();
    expect(shortcutFor({ key: ' ', targetTag: 'TEXTAREA' })).toBeNull();
    expect(shortcutFor({ key: '1', targetTag: 'SELECT' })).toBeNull();
    expect(shortcutFor({ key: 'm', targetEditable: true })).toBeNull();
    expect(shortcutFor({ key: 'm', ctrlKey: true })).toBeNull();
    expect(shortcutFor({ key: '.', metaKey: true })).toBeNull();
    expect(shortcutFor({ key: '1', altKey: true })).toBeNull();
  });

  it('lets Space activate a focused control', () => {
    expect(shortcutFor({ key: ' ', targetTag: 'BUTTON' })).toBeNull();
    expect(shortcutFor({ key: ' ', targetTag: 'DIV', targetRole: 'switch' })).toBeNull();
    // Other shortcuts still work with a button focused.
    expect(shortcutFor({ key: ']', targetTag: 'BUTTON' })).toBe('tempo-up');
  });

  it('ignores auto-repeat for transport keys but not for tempo', () => {
    expect(shortcutFor({ key: ' ', repeat: true })).toBeNull();
    expect(shortcutFor({ key: '2', repeat: true })).toBeNull();
    expect(shortcutFor({ key: 'm', repeat: true })).toBeNull();
    expect(shortcutFor({ key: ']', repeat: true })).toBe('tempo-up');
  });
});

describe('applySettingsShortcut', () => {
  const s = DEFAULT_SETTINGS;

  it('steps the tempo and clamps it to the range', () => {
    expect(applySettingsShortcut('tempo-up', s)!.tabla.tempo).toBe(s.tabla.tempo + 1);
    expect(applySettingsShortcut('tempo-down-coarse', s)!.tabla.tempo).toBe(s.tabla.tempo - 10);
    const fast = { ...s, tabla: { ...s.tabla, tempo: TEMPO_MAX - 3 } };
    expect(applySettingsShortcut('tempo-up-coarse', fast)!.tabla.tempo).toBe(TEMPO_MAX);
    const slow = { ...s, tabla: { ...s.tabla, tempo: TEMPO_MIN } };
    expect(applySettingsShortcut('tempo-down', slow)!.tabla.tempo).toBe(TEMPO_MIN);
  });

  it('steps the pitch by a semitone within the tonic range', () => {
    expect(applySettingsShortcut('pitch-up', s)!.pitch.tonic).toBe(s.pitch.tonic + 1);
    const top = { ...s, pitch: { ...s.pitch, tonic: TONIC_MAX_MIDI } };
    expect(applySettingsShortcut('pitch-up', top)!.pitch.tonic).toBe(TONIC_MAX_MIDI);
    const bottom = { ...s, pitch: { ...s.pitch, tonic: TONIC_MIN_MIDI } };
    expect(applySettingsShortcut('pitch-down', bottom)!.pitch.tonic).toBe(TONIC_MIN_MIDI);
  });

  it('toggles mute, and leaves engine actions to the engine', () => {
    expect(applySettingsShortcut('mute', s)!.master.muted).toBe(!s.master.muted);
    expect(applySettingsShortcut('play-pause', s)).toBeNull();
    expect(applySettingsShortcut('toggle-tabla', s)).toBeNull();
  });
});
