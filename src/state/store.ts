import { effect, signal } from '@preact/signals';
import { JsonStore } from '../services/storage/localStore';
import { DEFAULT_SETTINGS, sanitizeSettings, type AppSettings } from './settings';

export const SETTINGS_KEY = 'sursangat:settings';
const SAVE_DELAY_MS = 400;

const storage = new JsonStore();

/** The live settings. Replace the whole object (see updateSettings) so subscribers re-render. */
export const settings = signal<AppSettings>(sanitizeSettings(storage.read(SETTINGS_KEY) ?? DEFAULT_SETTINGS));

/** False when the last save failed (private browsing, full storage). */
export const settingsSaved = signal(true);

export function updateSettings(change: (current: AppSettings) => AppSettings): void {
  settings.value = sanitizeSettings(change(settings.value));
}

export function resetSettings(): void {
  settings.value = sanitizeSettings(DEFAULT_SETTINGS);
}

let timer: ReturnType<typeof setTimeout> | undefined;

function flush(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  settingsSaved.value = storage.write(SETTINGS_KEY, settings.peek());
}

// Auto-save: every change is written shortly after the last one, and immediately when the app is
// hidden (it may never come back: iOS kills background apps without warning).
effect(() => {
  void settings.value;
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(flush, SAVE_DELAY_MS);
});

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
}
