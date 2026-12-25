import { signal } from '@preact/signals';
import { noteLabel } from '../music/tuning/pitch';
import { settings, updateSettings } from '../state/store';
import { engine, engineState } from './engine';
import { applySettingsShortcut, resolveKey, type ShortcutAction } from './shortcuts';

/** What the last shortcut did, for a screen-reader live region. */
export const shortcutAnnouncement = signal('');

/** How long the live region stays empty before a message, so a repeated message is read again. */
const ANNOUNCE_GAP_MS = 60;
let pending: ReturnType<typeof setTimeout> | undefined;

/**
 * Puts `message` in the live region. It's emptied first and filled a moment later, because a screen
 * reader only speaks a change: "Muted" again after a mute from the button would otherwise be silent.
 */
function say(message: string): void {
  clearTimeout(pending);
  shortcutAnnouncement.value = '';
  pending = setTimeout(() => {
    shortcutAnnouncement.value = message;
  }, ANNOUNCE_GAP_MS);
}

function announce(action: ShortcutAction): void {
  const s = settings.peek();
  if (action === 'mute') say(s.master.muted ? 'Muted' : 'Unmuted');
  else if (action.startsWith('tempo')) say(`Tempo ${s.tabla.tempo}`);
  else if (action.startsWith('pitch')) say(`Pitch ${noteLabel(s.pitch.tonic)}`);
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
  const resolved = resolveKey({
    key: e.key,
    ctrlKey: e.ctrlKey,
    metaKey: e.metaKey,
    altKey: e.altKey,
    repeat: e.repeat,
    targetTag: target?.tagName,
    targetEditable: target?.isContentEditable ?? false,
    targetRole: target?.getAttribute('role') ?? null,
    targetType: target instanceof HTMLInputElement ? target.type : null,
  }, settings.peek().pedal);
  if (!resolved) return;
  // Esc always stops everything, wherever the focus is: it's the key to reach for when sound has to
  // stop now. The app's <details> are disclosure sections left open on purpose, not menus, and the
  // disclosure pattern gives Escape no meaning, so there is nothing for it to close first.
  e.preventDefault();
  // A held transport key is swallowed without acting again.
  if (resolved.run) run(resolved.action);
}

/** Turns the shortcuts on; returns a function that turns them off. */
export function installShortcuts(): () => void {
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
