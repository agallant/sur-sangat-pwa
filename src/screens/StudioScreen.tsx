import { EngineStatusBadge } from '../components/EngineStatus';
import { PitchControl } from '../components/PitchControl';
import { Slider } from '../components/Slider';
import { PresetsPanel } from '../components/presets/PresetsPanel';
import { TablaPanel } from '../components/tabla/TablaPanel';
import { TanpuraPanel } from '../components/tanpura/TanpuraPanel';
import { engine, engineState } from '../app/engine';
import { goalReached, sessionSeconds } from '../app/practice';
import { formatClock } from '../state/practice';
import { online } from '../services/platform';
import { applyUpdate, updateReady } from '../pwa/register';
import { settings, settingsSaved, updateSettings } from '../state/store';

function RecoveryBanner() {
  const { status, interrupted } = engineState.value;
  const lost = status === 'suspended' || status === 'interrupted' || (status === 'running' && interrupted.size > 0);
  if (!lost) return null;
  return (
    <div class="banner banner--warn" role="alert">
      <span>
        {status === 'interrupted'
          ? 'Another app or a call took over the audio.'
          : 'The browser paused the audio.'}{' '}
        {interrupted.size > 0 ? 'Tap to pick up where you left off.' : 'Tap to turn it back on.'}
      </span>
      <button type="button" class="btn btn--primary" onClick={() => void engine.recover()}>
        Resume audio
      </button>
    </div>
  );
}

function GoalBanner() {
  const goal = settings.value.practice.goalMinutes;
  if (!goalReached.value || goal === 0) return null;
  return (
    <div class="banner banner--good" role="status">
      <span>Goal reached: {goal} minutes of practice this session.</span>
      <a class="btn" href="#practice">
        See practice
      </a>
    </div>
  );
}

function UpdateBanner() {
  if (!updateReady.value) return null;
  return (
    <div class="banner" role="status">
      <span>A new version of SurSangat is ready.</span>
      <button type="button" class="btn" onClick={applyUpdate}>
        Update
      </button>
    </div>
  );
}

function MasterStrip() {
  const { status, playing, starting } = engineState.value;
  const master = settings.value.master;
  const needsStart = status === 'idle' || status === 'error' || status === 'closed';
  const anyOn = playing.size > 0 || starting.size > 0;
  return (
    <section class="panel master" aria-labelledby="master-title">
      <div class="panel__head">
        <h2 id="master-title" class="panel__title">
          Master
        </h2>
        <EngineStatusBadge status={status} />
      </div>
      <div class="master__transport">
        <button
          type="button"
          class={`btn btn--play${anyOn ? ' is-playing' : ''}`}
          onClick={() => (anyOn ? engine.pauseAll() : void engine.playAll())}
        >
          {anyOn ? 'Pause all' : 'Play all'}
        </button>
        <button type="button" class="btn" disabled={!anyOn} onClick={() => engine.stopAll()}>
          Stop all
        </button>
        {needsStart && (
          <button type="button" class="btn" onClick={() => void engine.unlock()}>
            Start audio engine
          </button>
        )}
      </div>
      <PitchControl />
      <div class="master__controls">
        {status === 'unsupported' && (
          <p class="note">This browser has no Web Audio support, so SurSangat can't make sound here.</p>
        )}
        <div class="master__volume">
          <Slider
            label="Master volume"
            value={master.volume}
            min={0}
            max={100}
            onChange={(volume) => updateSettings((s) => ({ ...s, master: { ...s.master, volume } }))}
          />
        </div>
        <button
          type="button"
          class={`btn btn--toggle${master.muted ? ' is-on' : ''}`}
          aria-pressed={master.muted}
          onClick={() => updateSettings((s) => ({ ...s, master: { ...s.master, muted: !s.master.muted } }))}
        >
          {master.muted ? 'Muted' : 'Mute'}
        </button>
      </div>
    </section>
  );
}

export function StudioScreen() {
  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <img src={`${import.meta.env.BASE_URL}icons/favicon.svg`} alt="" width="36" height="36" />
          <div>
            <h1 class="brand__name">SurSangat</h1>
            <p class="brand__tag">Indian Classical Music Studio</p>
          </div>
        </div>
        <div class="topbar__right">
          {!online.value && <span class="badge badge--offline">Offline</span>}
          {!settingsSaved.value && <span class="badge badge--error">Settings not saved</span>}
          <a class="btn practice-link" href="#practice" aria-label={sessionSeconds.value > 0 ? `Practice, session ${formatClock(sessionSeconds.value)}` : 'Practice'}>
            {sessionSeconds.value > 0 ? <span class="practice-link__clock">{formatClock(sessionSeconds.value)}</span> : 'Practice'}
          </a>
          <a class="btn" href="#settings">
            Settings
          </a>
        </div>
      </header>
      <UpdateBanner />
      <GoalBanner />
      <RecoveryBanner />
      <main class="studio">
        <MasterStrip />
        <TanpuraPanel />
        <TablaPanel />
        <PresetsPanel />
      </main>
    </div>
  );
}
