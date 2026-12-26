import { useSignal } from '@preact/signals';
import { Fragment } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { engine, engineState } from '../app/engine';
import { ACTION_LABEL, PEDAL_ACTIONS, SHORTCUTS, type ShortcutAction } from '../app/shortcuts';
import type { Script } from '../music/script';
import { screenWake, wakeStatus } from '../app/wake';
import { BUILD } from '../build-info';
import { engineStatusText } from '../components/EngineStatus';
import { Segmented } from '../components/Segmented';
import { StorageWarning } from '../components/StorageWarning';
import { Switch } from '../components/Switch';
import {
  installAvailable,
  isIos,
  isStandalone,
  promptInstall,
  requestPersistence,
  storageInfo,
  type StorageInfo,
} from '../services/platform';
import { offlineReady } from '../pwa/register';
import { ImportError, MAX_IMPORT_BYTES, TOO_LARGE, describeRejected, makeBackup, makeThekaFile, mergeLibraries, parseImport, type ParsedImport } from '../state/backup';
import { datedName, saveTextFile } from '../services/files';
import type { Rejected } from '../state/library';
import { library, replaceLibrary, resetSettings, settings, updateSettings } from '../state/store';
import type { LatencyPreference, LayoutPreference, MotionPreference } from '../state/settings';

function formatBytes(n: number | null): string {
  if (n === null) return 'unknown';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function ms(seconds: number | null): string {
  return seconds === null ? 'not reported' : `${Math.round(seconds * 1000)} ms`;
}

function Diagnostics() {
  const tick = useSignal(0);
  useEffect(() => {
    const t = setInterval(() => (tick.value += 1), 1000);
    return () => clearInterval(t);
  }, []);
  void tick.value;
  void engineState.value;
  const d = engine.diagnostics();
  return (
    <dl class="facts">
      <dt>Engine</dt>
      <dd>{engineStatusText(d.status)}</dd>
      <dt>Sample rate</dt>
      <dd>{d.sampleRate ? `${d.sampleRate} Hz` : '—'}</dd>
      <dt>Base latency</dt>
      <dd>{d.sampleRate ? ms(d.baseLatency) : '—'}</dd>
      <dt>Output latency</dt>
      <dd>{d.sampleRate ? ms(d.outputLatency) : '—'}</dd>
      <dt>Audio clock</dt>
      <dd>{d.currentTime === null ? '—' : `${d.currentTime.toFixed(1)} s`}</dd>
      <dt>Output level</dt>
      <dd>{Number.isFinite(d.outputLevelDb) && d.outputLevelDb > -90 ? `${d.outputLevelDb.toFixed(0)} dBFS` : 'silent'}</dd>
      <dt>Limiter</dt>
      <dd>{d.limiterReductionDb < -0.1 ? `${d.limiterReductionDb.toFixed(1)} dB` : 'idle'}</dd>
      <dt>Recoveries</dt>
      <dd>{d.recoveries}</dd>
      {d.lastError && (
        <>
          <dt>Last error</dt>
          <dd>{d.lastError}</dd>
        </>
      )}
    </dl>
  );
}

function PedalSection() {
  const pedal = settings.value.pedal;
  const set = (change: Partial<typeof pedal>) => updateSettings((c) => ({ ...c, pedal: { ...c.pedal, ...change } }));
  const choice = (id: string, label: string, value: ShortcutAction, onChange: (a: ShortcutAction) => void) => (
    <div class="field">
      <label class="slider__label" for={id}>
        {label}
      </label>
      <select id={id} class="select" value={value} disabled={!pedal.on} onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value as ShortcutAction)}>
        {PEDAL_ACTIONS.map((a) => (
          <option key={a} value={a}>
            {ACTION_LABEL[a]}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <section class="panel" aria-labelledby="pedal-title">
      <h2 id="pedal-title" class="panel__title">
        Foot pedal
      </h2>
      <Switch
        label="Use a foot pedal"
        description="For Bluetooth page-turner pedals, so both hands stay free."
        checked={pedal.on}
        onChange={(on) => set({ on })}
      />
      {choice('pedal-left', 'Left pedal (Page Up, ← or ↑)', pedal.left, (left) => set({ left }))}
      {choice('pedal-right', 'Right pedal (Page Down, → or ↓)', pedal.right, (right) => set({ right }))}
      <p class="note">
        Pair the pedal with this device first. While this is on, Page Up and Page Down no longer
        scroll; on a slider or a choice, the arrow keys keep moving it.
      </p>
    </section>
  );
}

function keepAwakeText(on: boolean): string {
  if (!screenWake.supported) return 'This browser can\'t keep the screen on. On iPhone and iPad it needs iOS 16.4 or later in Safari, or 18.4 or later from the home screen.';
  if (!on) return 'Off: the screen dims and locks as usual. Playback carries on where the system allows it.';
  switch (wakeStatus.value) {
    case 'active':
      return 'On now: the screen stays on until playback stops.';
    case 'refused':
      return 'The system refused this time (Low Power Mode can do that). The screen may lock as usual.';
    default:
      return 'The screen stays on while the tanpura or tabla plays.';
  }
}

function StorageSection() {
  const info = useSignal<StorageInfo | null>(null);
  const message = useSignal('');
  const refresh = () => void storageInfo().then((i) => (info.value = i));
  useEffect(refresh, []);
  const i = info.value;
  return (
    <section class="panel" aria-labelledby="storage-title">
      <h2 id="storage-title" class="panel__title">
        Storage
      </h2>
      <dl class="facts">
        <dt>Used</dt>
        <dd>
          {formatBytes(i?.usage ?? null)}
          {i?.quota ? ` of ${formatBytes(i.quota)}` : ''}
        </dd>
        <dt>Protected from clean-up</dt>
        <dd>{i?.persisted === null || !i ? 'unknown' : i.persisted ? 'yes' : 'no'}</dd>
        <dt>Offline copy</dt>
        <dd>{offlineReady.value ? 'installed' : 'not yet'}</dd>
      </dl>
      <p class="note">
        Settings are kept on this device only. Browsers can clear data for sites you haven't added
        to the home screen (Safari does after a few weeks without a visit), so install the app and
        allow protected storage to keep them.
      </p>
      <div class="actions">
        {i?.persisted === false && (
          <button
            type="button"
            class="btn"
            onClick={() =>
              void requestPersistence().then((ok) => {
                message.value = ok ? 'Storage is now protected.' : 'The browser declined. Installing the app usually helps.';
                refresh();
              })
            }
          >
            Protect storage
          </button>
        )}
        <button
          type="button"
          class="btn btn--danger"
          onClick={() => {
            if (window.confirm('Reset every setting to its default?')) {
              resetSettings();
              message.value = 'Settings reset.';
            }
          }}
        >
          Reset settings
        </button>
      </div>
      {message.value && (
        <p class="note" role="status">
          {message.value}
        </p>
      )}
    </section>
  );
}

function ShortcutsSection() {
  return (
    <section class="panel" aria-labelledby="shortcuts-title">
      <h2 id="shortcuts-title" class="panel__title">
        Keyboard shortcuts
      </h2>
      <p class="note">With a hardware keyboard. They work anywhere except while typing in a field.</p>
      <dl class="facts shortcuts">
        {SHORTCUTS.map((s) => (
          <Fragment key={s.action}>
            <dt>
              {s.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd>{s.description}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

function BackupSection() {
  const pending = useSignal<ParsedImport | null>(null);
  const message = useSignal('');
  const skipped = useSignal<readonly Rejected[]>([]);
  /** Which file read is current: a slower, earlier read must not replace a later one. */
  const reading = useRef(0);
  const lib = library.value;

  const exportFile = async (kind: 'backup' | 'thekas') => {
    const data = kind === 'backup' ? makeBackup(settings.peek(), library.peek()) : makeThekaFile(library.peek().thekas);
    const result = await saveTextFile(datedName(kind === 'backup' ? 'sursangat-backup' : 'sursangat-thekas'), JSON.stringify(data, null, 2));
    if (result !== 'cancelled') message.value = kind === 'backup' ? 'Backup saved.' : 'Thekas saved.';
  };

  const readFile = async (file: File) => {
    const token = ++reading.current;
    skipped.value = [];
    pending.value = null;
    message.value = 'Reading the file…';
    try {
      // Refuse a huge file before reading it: reading alone could take a phone's memory.
      if (file.size > MAX_IMPORT_BYTES) throw new ImportError(TOO_LARGE);
      const text = await file.text();
      if (token !== reading.current) return;
      const parsed = parseImport(text);
      pending.value = parsed;
      skipped.value = parsed.rejected;
      const { presets, thekas } = parsed.library;
      message.value = `Found ${presets.length} preset${presets.length === 1 ? '' : 's'} and ${thekas.length} theka${thekas.length === 1 ? '' : 's'}${parsed.settings ? ', plus settings' : ''}.`;
    } catch (e) {
      if (token !== reading.current) return;
      message.value = e instanceof ImportError ? e.message : "The file couldn't be read.";
    }
  };

  const add = () => {
    const p = pending.value;
    if (!p) return;
    const merged = mergeLibraries(library.peek(), p.library);
    replaceLibrary(merged.library);
    skipped.value = [...skipped.value, ...merged.rejected];
    message.value = `Added ${merged.added.presets} preset${merged.added.presets === 1 ? '' : 's'} and ${merged.added.thekas} theka${merged.added.thekas === 1 ? '' : 's'}.`;
    pending.value = null;
  };

  const restore = () => {
    const p = pending.value;
    if (!p || !window.confirm('Replace all your presets, thekas and settings with the backup?')) return;
    replaceLibrary(p.library);
    if (p.settings) {
      const restored = p.settings;
      updateSettings(() => restored);
    }
    message.value = 'Backup restored.';
    pending.value = null;
  };

  return (
    <section class="panel" aria-labelledby="backup-title">
      <h2 id="backup-title" class="panel__title">
        Backup and restore
      </h2>
      <p class="note">
        Save your settings, {lib.presets.length} preset{lib.presets.length === 1 ? '' : 's'} and{' '}
        {lib.thekas.length} theka{lib.thekas.length === 1 ? '' : 's'} as a file, to move them to
        another device or keep them safe.
      </p>
      <div class="actions">
        <button type="button" class="btn btn--primary" onClick={() => void exportFile('backup')}>
          Save backup
        </button>
        <button type="button" class="btn" disabled={lib.thekas.length === 0} onClick={() => void exportFile('thekas')}>
          Save my thekas only
        </button>
        <label class="btn file-button">
          Open a file…
          <input
            type="file"
            accept="application/json,.json"
            class="visually-hidden"
            onChange={(e) => {
              const input = e.currentTarget as HTMLInputElement;
              const file = input.files?.[0];
              input.value = '';
              if (file) void readFile(file);
            }}
          />
        </label>
      </div>
      {pending.value && (
        <div class="actions">
          <button type="button" class="btn btn--primary" onClick={add}>
            Add to my presets and thekas
          </button>
          {pending.value.kind === 'backup' && (
            <button type="button" class="btn btn--danger" onClick={restore}>
              Restore everything from it
            </button>
          )}
          <button type="button" class="btn" onClick={() => {
              reading.current += 1;
              pending.value = null;
              skipped.value = [];
              message.value = '';
            }}>
            Cancel
          </button>
        </div>
      )}
      <p class="note" role="status">
        {message.value}
      </p>
      {skipped.value.length > 0 && (
        <ul class="note problems">
          {describeRejected(skipped.value).map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InstallSection() {
  if (isStandalone()) {
    return (
      <section class="panel" aria-labelledby="install-title">
        <h2 id="install-title" class="panel__title">
          Install
        </h2>
        <p class="note">SurSangat is installed on this device.</p>
      </section>
    );
  }
  return (
    <section class="panel" aria-labelledby="install-title">
      <h2 id="install-title" class="panel__title">
        Install
      </h2>
      {installAvailable.value ? (
        <button type="button" class="btn btn--primary" onClick={() => void promptInstall()}>
          Install SurSangat
        </button>
      ) : isIos() ? (
        <p class="note">
          In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. The
          installed app opens full screen and works offline.
        </p>
      ) : (
        <p class="note">
          Use your browser's menu and choose <strong>Install app</strong> or{' '}
          <strong>Add to Home screen</strong>. The installed app works offline.
        </p>
      )}
    </section>
  );
}

export function SettingsScreen() {
  const s = settings.value;
  return (
    <div class="app">
      <header class="topbar">
        <a class="btn" href="#">
          ← Studio
        </a>
        <h1 class="topbar__title">Settings</h1>
        <span />
      </header>
      <StorageWarning />
      <main class="settings">
        <section class="panel" aria-labelledby="audio-title">
          <h2 id="audio-title" class="panel__title">
            Audio
          </h2>
          <Segmented<LatencyPreference>
            label="Output buffer"
            value={s.audio.latency}
            options={[
              { value: 'playback', label: 'Steady' },
              { value: 'balanced', label: 'Balanced' },
              { value: 'interactive', label: 'Low latency' },
            ]}
            onChange={(latency) => updateSettings((c) => ({ ...c, audio: { ...c.audio, latency } }))}
          />
          <p class="note">
            "Steady" gives the most glitch-free playback on busy phones. A change applies the next
            time the app starts.
          </p>
          <Switch
            label="Pause when the app is hidden"
            description="Off: keeps playing with the screen locked or in another app, where the system allows it."
            checked={s.audio.pauseWhenHidden}
            onChange={(pauseWhenHidden) => updateSettings((c) => ({ ...c, audio: { ...c.audio, pauseWhenHidden } }))}
          />
          <h3 class="panel__subtitle">Diagnostics</h3>
          <Diagnostics />
        </section>

        <section class="panel" aria-labelledby="display-title">
          <h2 id="display-title" class="panel__title">
            Display
          </h2>
          <Segmented<LayoutPreference>
            label="Layout"
            value={s.display.layout}
            options={[
              { value: 'auto', label: 'Automatic' },
              { value: 'compact', label: 'Compact' },
              { value: 'studio', label: 'Studio' },
            ]}
            onChange={(layout) => updateSettings((c) => ({ ...c, display: { ...c.display, layout } }))}
          />
          <Segmented<MotionPreference>
            label="Animation"
            value={s.display.motion}
            options={[
              { value: 'system', label: 'System' },
              { value: 'reduce', label: 'Reduced' },
              { value: 'full', label: 'Full' },
            ]}
            onChange={(motion) => updateSettings((c) => ({ ...c, display: { ...c.display, motion } }))}
          />
          <Switch
            label="Keep the screen on while playing"
            description={keepAwakeText(s.display.keepAwake)}
            checked={s.display.keepAwake && screenWake.supported}
            disabled={!screenWake.supported}
            onChange={(keepAwake) => updateSettings((c) => ({ ...c, display: { ...c.display, keepAwake } }))}
          />
          <Segmented<Script>
            label="Bols, swaras and taal names"
            value={s.display.script}
            options={[
              { value: 'latin', label: 'Dha Dhin · Sa Pa' },
              { value: 'devanagari', label: 'धा धिं · सा प', lang: 'hi' },
            ]}
            onChange={(script) => updateSettings((c) => ({ ...c, display: { ...c.display, script } }))}
          />
          <p class="note">
            Devanagari shows the bols in the beat display, the tanpura’s swaras and taal names as
            they are written in Hindi notation, with ऽ for a rest. Bols are still typed in Latin
            letters, and the rest of the app is in English for now.
          </p>
        </section>

        <PedalSection />
        <StorageSection />
        <BackupSection />
        <ShortcutsSection />
        <InstallSection />

        <section class="panel" aria-labelledby="about-title">
          <h2 id="about-title" class="panel__title">
            About
          </h2>
          <p class="note">
            SurSangat is a digital tabla and tanpura for Indian classical music practice. It runs
            entirely on this device: no account, no server, no tracking. Every sound is synthesized
            on the device.
          </p>
          <dl class="facts">
            <dt>Version</dt>
            <dd>{BUILD.version}</dd>
            <dt>Build</dt>
            <dd>
              {BUILD.label} · <code>{BUILD.shortSha}</code>
            </dd>
          </dl>
        </section>
      </main>
    </div>
  );
}
