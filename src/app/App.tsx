import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { SettingsScreen } from '../screens/SettingsScreen';
import { StudioScreen } from '../screens/StudioScreen';
import { SharedScreen } from '../screens/SharedScreen';
import { PracticeScreen } from '../screens/PracticeScreen';
import { ThekasScreen } from '../screens/ThekasScreen';
import { isShareHash } from '../state/share';
import { settings } from '../state/store';
import { installShortcuts, shortcutAnnouncement } from './keyboard';
import './practice';
import './wake';

type Screen = 'studio' | 'settings' | 'thekas' | 'practice' | 'shared';

function screenFromHash(): Screen {
  const h = window.location.hash;
  if (isShareHash(h)) return 'shared';
  return h === '#settings' ? 'settings' : h === '#thekas' ? 'thekas' : h === '#practice' ? 'practice' : 'studio';
}

/**
 * Screens, switched by the URL hash so the back button and gestures work as expected and a
 * reload keeps the player where they were. Hash routing needs no server rewrites on GitHub Pages.
 */
export function App() {
  const screen = useSignal<Screen>(screenFromHash());

  useEffect(() => {
    const onHash = () => (screen.value = screenFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => installShortcuts(), []);

  const { layout, motion } = settings.value.display;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.layout = layout;
    root.dataset.motion = motion;
  }, [layout, motion]);

  const view =
    screen.value === 'settings' ? (
      <SettingsScreen />
    ) : screen.value === 'thekas' ? (
      <ThekasScreen />
    ) : screen.value === 'shared' ? (
      <SharedScreen hash={window.location.hash} />
    ) : screen.value === 'practice' ? (
      <PracticeScreen />
    ) : (
      <StudioScreen />
    );
  return (
    <>
      {view}
      <p class="visually-hidden" role="status" aria-live="polite">
        {shortcutAnnouncement.value}
      </p>
    </>
  );
}
