import { render } from 'preact';
import { App } from './app/App';
import { engine } from './app/engine';
import { registerServiceWorker } from './pwa/register';
import { watchPlatform } from './services/platform';
import './styles/app.css';

watchPlatform();
registerServiceWorker(() => engine.anyPlaying());
render(<App />, document.getElementById('app')!);
