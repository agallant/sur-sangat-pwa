import { computed, signal } from '@preact/signals';
import { settings } from '../state/store';

const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const systemPrefersReduced = signal(query?.matches ?? false);
query?.addEventListener?.('change', (e) => (systemPrefersReduced.value = e.matches));

/** True when animation should be kept to a minimum: the app's setting, or the system's. */
export const reducedMotion = computed(() => {
  const pref = settings.value.display.motion;
  return pref === 'reduce' || (pref === 'system' && systemPrefersReduced.value);
});
