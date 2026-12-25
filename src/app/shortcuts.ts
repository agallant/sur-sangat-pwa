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
  { keys: ['Esc'], action: 'stop-all', description: 'Stop everything' },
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

/** What a foot pedal can do: the transport, tempo and pitch shortcuts. */
export const PEDAL_ACTIONS: readonly ShortcutAction[] = [
  'play-pause',
  'stop-all',
  'toggle-tabla',
  'toggle-tanpura',
  'tempo-up-coarse',
  'tempo-down-coarse',
  'tempo-up',
  'tempo-down',
  'pitch-up',
  'pitch-down',
  'mute',
];

export const ACTION_LABEL: Record<ShortcutAction, string> = Object.fromEntries(SHORTCUTS.map((s) => [s.action, s.description])) as Record<
  ShortcutAction,
  string
>;

/**
 * Keys that Bluetooth page-turner pedals send. Most send Page Up / Page Down; some send the arrow
 * keys. The first pedal (left, or "previous page") is any of the first set.
 */
export const PEDAL_LEFT_KEYS = ['PageUp', 'ArrowLeft', 'ArrowUp'];
export const PEDAL_RIGHT_KEYS = ['PageDown', 'ArrowRight', 'ArrowDown'];

export interface PedalMapping {
  on: boolean;
  left: ShortcutAction;
  right: ShortcutAction;
}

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
  /** The focused input's type ("range", "text"…), if it is an input. */
  targetType?: string | null;
}

/** What to do with a key press: the action, and whether to run it (false: only swallow the key). */
export interface KeyResolution {
  action: ShortcutAction;
  run: boolean;
}

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
/** Controls where Space (and Esc, in a menu) already do something. */
const ACTIVATING_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);
/** Controls where the arrow keys already move something. */
const ARROW_ROLES = new Set(['radio', 'slider', 'spinbutton', 'tab', 'menuitem', 'option']);
const ACTIVATING_ROLES = new Set(['button', 'switch', 'checkbox', 'radio', 'tab', 'menuitem', 'option', 'slider', 'spinbutton']);

/**
 * The action for a key press, or null to leave the key to the browser. With a foot pedal on, the
 * keys pedals send (Page Up/Down, arrows) do what the pedal is set to, except in a text field or
 * on a slider, where the arrows keep their usual job.
 */
export function shortcutFor(e: KeyInfo, pedal?: PedalMapping): ShortcutAction | null {
  const r = resolveKey(e, pedal);
  return r?.run ? r.action : null;
}

/**
 * Like `shortcutFor`, but also says which keys to swallow without acting: a held transport key
 * repeats, and acting again would start and stop over and over, but left to the browser a held
 * Page Down would scroll the page.
 */
export function resolveKey(e: KeyInfo, pedal?: PedalMapping): KeyResolution | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  // A range input takes no typing: only a pedal acts there, and its arrows still move it.
  const range = e.targetTag === 'INPUT' && e.targetType === 'range';
  if (e.targetEditable || (e.targetTag && TYPING_TAGS.has(e.targetTag) && !range)) return null;
  const pedalAction = !pedal?.on
    ? null
    : PEDAL_LEFT_KEYS.includes(e.key)
      ? pedal.left
      : PEDAL_RIGHT_KEYS.includes(e.key)
        ? pedal.right
        : null;
  if (range && !pedalAction) return null;
  if (pedalAction && e.key.startsWith('Arrow') && (range || (e.targetRole && ARROW_ROLES.has(e.targetRole)))) return null;
  const action = pedalAction ?? BY_KEY[e.key] ?? null;
  if (!action) return null;
  const onControl = (e.targetTag && ACTIVATING_TAGS.has(e.targetTag)) || (e.targetRole && ACTIVATING_ROLES.has(e.targetRole));
  // Space activates a focused control; a pedal press is never a click, so it always counts.
  if (action === 'play-pause' && onControl && !pedalAction) return null;
  // Holding a transport key shouldn't start and stop over and over; tempo and pitch may repeat.
  const run = !(e.repeat && (action === 'play-pause' || action === 'stop-all' || action === 'mute' || action.startsWith('toggle-')));
  return { action, run };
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
