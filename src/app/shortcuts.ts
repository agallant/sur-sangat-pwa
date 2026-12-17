import { clampTonic } from '../music/tuning/pitch';
import { TEMPO_COARSE_STEP, TEMPO_FINE_STEP, clampTempo } from '../music/tabla/tempo';
import type { AppSettings } from '../state/settings';

/**
 * Keyboard shortcuts for a hardware keyboard (a tablet case, a laptop). They only fire when the
 * focus isn't in something that takes typing, and Space on a focused control keeps its own meaning.
 */
export type ShortcutAction =
  | 'play-pause'
  | 'stop-all'
  | 'mute'
  | 'toggle-tanpura'
  | 'toggle-tabla'
  | 'tempo-up'
  | 'tempo-down'
  | 'tempo-up-coarse'
  | 'tempo-down-coarse'
  | 'pitch-up'
  | 'pitch-down';

export interface Shortcut {
  keys: string[];
  action: ShortcutAction;
  description: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { keys: ['Space'], action: 'play-pause', description: 'Play or pause everything' },
  { keys: ['Esc'], action: 'stop-all', description: 'Stop everything (in an open menu, close the menu)' },
  { keys: ['M'], action: 'mute', description: 'Mute or unmute the master output' },
  { keys: ['1'], action: 'toggle-tanpura', description: 'Start or stop the tanpura' },
  { keys: ['2'], action: 'toggle-tabla', description: 'Start or stop the tabla' },
  { keys: [']'], action: 'tempo-up', description: `Tabla tempo up ${TEMPO_FINE_STEP}` },
  { keys: ['['], action: 'tempo-down', description: `Tabla tempo down ${TEMPO_FINE_STEP}` },
  { keys: ['}'], action: 'tempo-up-coarse', description: `Tabla tempo up ${TEMPO_COARSE_STEP}` },
  { keys: ['{'], action: 'tempo-down-coarse', description: `Tabla tempo down ${TEMPO_COARSE_STEP}` },
  { keys: ['.'], action: 'pitch-up', description: 'Pitch (Sa) up a semitone' },
  { keys: [','], action: 'pitch-down', description: 'Pitch (Sa) down a semitone' },
];

const BY_KEY: Record<string, ShortcutAction> = {
  ' ': 'play-pause',
  Escape: 'stop-all',
  m: 'mute',
  M: 'mute',
  '1': 'toggle-tanpura',
  '2': 'toggle-tabla',
  ']': 'tempo-up',
  '[': 'tempo-down',
  '}': 'tempo-up-coarse',
  '{': 'tempo-down-coarse',
  '.': 'pitch-up',
  '>': 'pitch-up',
  ',': 'pitch-down',
  '<': 'pitch-down',
};

/** What matters about a key press and where the focus was. */
export interface KeyInfo {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  /** The focused element's tag name, upper case as the DOM gives it. */
  targetTag?: string;
  /** Whether the focused element takes typing (contenteditable). */
  targetEditable?: boolean;
  /** The focused element's ARIA role, if any. */
  targetRole?: string | null;
}

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
/** Controls where Space (and Esc, in a menu) already do something. */
const ACTIVATING_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);
const ACTIVATING_ROLES = new Set(['button', 'switch', 'checkbox', 'radio', 'tab', 'menuitem', 'option', 'slider', 'spinbutton']);

/** The action for a key press, or null to leave the key to the browser. */
export function shortcutFor(e: KeyInfo): ShortcutAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.targetEditable || (e.targetTag && TYPING_TAGS.has(e.targetTag))) return null;
  const action = BY_KEY[e.key] ?? null;
  if (!action) return null;
  const onControl = (e.targetTag && ACTIVATING_TAGS.has(e.targetTag)) || (e.targetRole && ACTIVATING_ROLES.has(e.targetRole));
  if (action === 'play-pause' && onControl) return null;
  // Holding a transport key shouldn't start and stop over and over; tempo and pitch may repeat.
  if (e.repeat && (action === 'play-pause' || action === 'stop-all' || action === 'mute' || action.startsWith('toggle-'))) return null;
  return action;
}

/** The settings after a settings shortcut (tempo, pitch, mute), or null for an engine action. */
export function applySettingsShortcut(action: ShortcutAction, s: AppSettings): AppSettings | null {
  const tempo = (delta: number) => ({ ...s, tabla: { ...s.tabla, tempo: clampTempo(s.tabla.tempo + delta) } });
  const pitch = (delta: number) => ({ ...s, pitch: { ...s.pitch, tonic: clampTonic(s.pitch.tonic + delta) } });
  switch (action) {
    case 'mute':
      return { ...s, master: { ...s.master, muted: !s.master.muted } };
    case 'tempo-up':
      return tempo(TEMPO_FINE_STEP);
    case 'tempo-down':
      return tempo(-TEMPO_FINE_STEP);
    case 'tempo-up-coarse':
      return tempo(TEMPO_COARSE_STEP);
    case 'tempo-down-coarse':
      return tempo(-TEMPO_COARSE_STEP);
    case 'pitch-up':
      return pitch(1);
    case 'pitch-down':
      return pitch(-1);
    default:
      return null;
  }
}
