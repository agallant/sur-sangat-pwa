import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { SettingsScreen } from '../screens/SettingsScreen';
import { StudioScreen } from '../screens/StudioScreen';
import { settings } from '../state/store';

type Screen = 'studio' | 'settings';

function screenFromHash(): Screen {
  return window.location.hash === '#settings' ? 'settings' : 'studio';
}

/**
 * Two screens, switched by the URL hash so the back button and gestures work as expected and a
 * reload keeps the player where they were. Hash routing needs no server rewrites on GitHub Pages.
 */
export function App() {
  const screen = useSignal<Screen>(screenFromHash());

  useEffect(() => {
    const onHash = () => (screen.value = screenFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const { layout, motion } = settings.value.display;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.layout = layout;
    root.dataset.motion = motion;
  }, [layout, motion]);

  return screen.value === 'settings' ? <SettingsScreen /> : <StudioScreen />;
}
