import { describe, expect, it } from 'vitest';
import { ACTION_LABEL, PEDAL_ACTIONS, SHORTCUTS, applySettingsShortcut, resolveKey, shortcutFor } from '../../src/app/shortcuts';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../src/state/settings';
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

describe('foot pedal', () => {
  const pedal = { on: true, left: 'play-pause', right: 'tempo-up-coarse' } as const;

  it('maps page-turner keys to the chosen actions when on', () => {
    expect(shortcutFor({ key: 'PageUp' }, pedal)).toBe('play-pause');
    expect(shortcutFor({ key: 'ArrowLeft' }, pedal)).toBe('play-pause');
    expect(shortcutFor({ key: 'PageDown' }, pedal)).toBe('tempo-up-coarse');
    expect(shortcutFor({ key: 'ArrowDown' }, pedal)).toBe('tempo-up-coarse');
    // Space on a focused button keeps its job, but a pedal press there still works.
    expect(shortcutFor({ key: 'PageUp', targetTag: 'BUTTON' }, pedal)).toBe('play-pause');
  });

  it('leaves the keys alone when off, in text fields and for arrows on a slider', () => {
    expect(shortcutFor({ key: 'PageUp' }, { ...pedal, on: false })).toBeNull();
    expect(shortcutFor({ key: 'PageUp' })).toBeNull();
    expect(shortcutFor({ key: 'PageUp', targetTag: 'INPUT' }, pedal)).toBeNull();
    expect(shortcutFor({ key: 'ArrowLeft', targetRole: 'slider' }, pedal)).toBeNull();
    expect(shortcutFor({ key: 'ArrowRight', targetRole: 'radio' }, pedal)).toBeNull();
    expect(shortcutFor({ key: 'PageDown', targetRole: 'slider' }, pedal)).toBe('tempo-up-coarse');
  });

  it('ignores a held pedal for transport actions, repeats tempo', () => {
    expect(shortcutFor({ key: 'PageUp', repeat: true }, pedal)).toBeNull();
    expect(shortcutFor({ key: 'PageDown', repeat: true }, pedal)).toBe('tempo-up-coarse');
  });

  it('swallows a held pedal without acting again, so the page does not scroll', () => {
    expect(resolveKey({ key: 'PageUp', repeat: true }, pedal)).toEqual({ action: 'play-pause', run: false });
    expect(resolveKey({ key: 'PageUp' }, pedal)).toEqual({ action: 'play-pause', run: true });
    expect(resolveKey({ key: 'PageDown', repeat: true }, pedal)).toEqual({ action: 'tempo-up-coarse', run: true });
    expect(resolveKey({ key: 'PageUp', repeat: true }, { ...pedal, on: false })).toBeNull();
  });

  it('works on a range input, whose arrows and typing guard stay as they were', () => {
    const range = { targetTag: 'INPUT', targetType: 'range' };
    expect(shortcutFor({ key: 'PageUp', ...range }, pedal)).toBe('play-pause');
    expect(shortcutFor({ key: 'PageDown', ...range }, pedal)).toBe('tempo-up-coarse');
    expect(shortcutFor({ key: 'ArrowLeft', ...range }, pedal)).toBeNull();
    expect(shortcutFor({ key: 'PageUp', ...range }, { ...pedal, on: false })).toBeNull();
    expect(shortcutFor({ key: ' ', ...range }, pedal)).toBeNull();
    expect(shortcutFor({ key: 'PageUp', targetTag: 'INPUT', targetType: 'text' }, pedal)).toBeNull();
  });

  it('keeps the pedal choice in settings, falling back when invalid', () => {
    const s = sanitizeSettings({ pedal: { on: true, left: 'toggle-tanpura', right: 'explode' }, practice: { goalMinutes: 999 } });
    expect(s.pedal).toEqual({ on: true, left: 'toggle-tanpura', right: 'toggle-tabla' });
    expect(s.practice.goalMinutes).toBe(180);
    expect(PEDAL_ACTIONS.every((a) => ACTION_LABEL[a].length > 0)).toBe(true);
  });
});
