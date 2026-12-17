import { signal } from '@preact/signals';
import { noteLabel } from '../music/tuning/pitch';
import { settings, updateSettings } from '../state/store';
import { engine, engineState } from './engine';
import { applySettingsShortcut, shortcutFor, type ShortcutAction } from './shortcuts';

/** What the last shortcut did, for a screen-reader live region. */
export const shortcutAnnouncement = signal('');

function announce(action: ShortcutAction): void {
  const s = settings.peek();
  if (action === 'mute') shortcutAnnouncement.value = s.master.muted ? 'Muted' : 'Unmuted';
  else if (action.startsWith('tempo')) shortcutAnnouncement.value = `Tempo ${s.tabla.tempo}`;
  else if (action.startsWith('pitch')) shortcutAnnouncement.value = `Pitch ${noteLabel(s.pitch.tonic)}`;
}

function run(action: ShortcutAction): void {
  const next = applySettingsShortcut(action, settings.peek());
  if (next) {
    updateSettings(() => next);
    announce(action);
    return;
  }
  const { playing, starting } = engineState.peek();
  switch (action) {
    case 'play-pause':
      if (playing.size > 0 || starting.size > 0) engine.pauseAll();
      else void engine.playAll();
      break;
    case 'stop-all':
      engine.stopAll();
      break;
    case 'toggle-tanpura':
      void engine.toggle('tanpura');
      break;
    case 'toggle-tabla':
      void engine.toggle('tabla');
      break;
    default:
      break;
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing) return;
  const target = e.target instanceof HTMLElement ? e.target : null;
  const action = shortcutFor({
    key: e.key,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
    repeat: e.repeat,
    targetTag: target?.tagName,
    targetEditable: target?.isContentEditable ?? false,
    targetRole: target?.getAttribute('role') ?? null,
  });
  if (!action) return;
  // Inside an open menu, Escape closes the menu (back to its toggle) rather than stopping playback.
  const menu = action === 'stop-all' ? target?.closest('details[open]') : null;
  if (menu instanceof HTMLDetailsElement) {
    e.preventDefault();
    menu.open = false;
    menu.querySelector('summary')?.focus();
    return;
  }
  e.preventDefault();
  run(action);
}

/** Turns the shortcuts on; returns a function that turns them off. */
export function installShortcuts(): () => void {
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
