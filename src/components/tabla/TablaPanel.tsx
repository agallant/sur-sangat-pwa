import { chooseTablaTempo, engine, engineState, tabla } from '../../app/engine';
import { DEFAULT_THEKA_ID, THEKAS, THEKA_GROUPS, thekaById } from '../../music/tabla/catalog';
import { BAYAN_TUNE_LIMIT, TEEP_FORCED_BELOW_MIDI, bayanBendCents, teepActive, teepAvailable, tablaPitch, type TablaConfig } from '../../music/tabla/config';
import { layaFor } from '../../music/tabla/tempo';
import { noteLabel } from '../../music/tuning/pitch';
import { reducedMotion } from '../../services/motion';
import { findTheka, settings, updateSettings, userThekas } from '../../state/store';
import { Slider } from '../Slider';
import { Switch } from '../Switch';
import { BeatDisplay } from './BeatDisplay';
import { LehraControl } from './LehraControl';
import { PracticePanel } from './PracticePanel';
import { TempoControl } from './TempoControl';
import { taalLang, taalText } from '../../music/script';

type TablaSettings = TablaConfig & { mix: { volume: number; muted: boolean } };

function update(change: (t: TablaSettings) => Partial<TablaSettings>) {
  updateSettings((s) => ({ ...s, tabla: { ...s.tabla, ...change(s.tabla) } }));
}

export function TablaPanel() {
  const t = settings.value.tabla;
  const { pitch } = settings.value;
  const script = settings.value.display.script;
  const { tonic } = pitch;
  const { playing, starting } = engineState.value;
  const isPlaying = playing.has('tabla');
  const isStarting = starting.has('tabla');
  const theka = findTheka(t.thekaId) ?? thekaById(DEFAULT_THEKA_ID)!;
  const laya = layaFor(t.tempo, t.layaThresholds);
  const forcedTeep = tonic < TEEP_FORCED_BELOW_MIDI;
  const canTeep = teepAvailable(tonic) && !forcedTeep;
  const { dayanHz, bayanHz } = tablaPitch(pitch, t.teep, t.bayanTune);

  return (
    <section class="panel instrument" aria-labelledby="tabla-title">
      <div class="panel__head">
        <h2 id="tabla-title" class="panel__title">
          Tabla
        </h2>
        <span class={`badge ${isPlaying ? 'badge--running' : isStarting ? 'badge--starting' : 'badge--idle'}`} role="status">
          <span class="badge__dot" aria-hidden="true" />
          {isPlaying ? 'Playing' : isStarting ? 'Preparing drums…' : 'Stopped'}
        </span>
      </div>

      <div class="instrument__transport">
        <button
          type="button"
          class={`btn btn--play${isPlaying ? ' is-playing' : ''}`}
          aria-pressed={isPlaying}
          onClick={() => void engine.toggle('tabla')}
        >
          {isPlaying || isStarting ? 'Stop tabla' : 'Play tabla'}
        </button>
        <button
          type="button"
          class={`btn btn--toggle${t.mix.muted ? ' is-on' : ''}`}
          aria-pressed={t.mix.muted}
          onClick={() => update((c) => ({ mix: { ...c.mix, muted: !c.mix.muted } }))}
        >
          {t.mix.muted ? 'Muted' : 'Mute'}
        </button>
      </div>

      <div class="field">
        <label class="slider__label" for="theka-select">
          Theka
        </label>
        <select
          id="theka-select"
          class="select"
          value={theka.id}
          onChange={(e) => {
            const id = (e.currentTarget as HTMLSelectElement).value;
            if (findTheka(id)) update(() => ({ thekaId: id }));
          }}
        >
          {THEKA_GROUPS.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.ids.map((id) => {
                const th = THEKAS.find((x) => x.id === id)!;
                return (
                  <option key={id} value={id}>
                    {th.number} · {th.name} ({th.parsed.matras.length}){th.provenance === 'practice' ? ' · practice' : ''}
                  </option>
                );
              })}
            </optgroup>
          ))}
          {userThekas.value.length > 0 && (
            <optgroup label="My thekas">
              {userThekas.value.map((th) => (
                <option key={th.id} value={th.id}>
                  {th.name} ({th.parsed.matras.length})
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <p class="theka-info">
          <span>
            <span lang={taalLang(theka.taal, script)}>{taalText(theka.taal, script)}</span> · {theka.parsed.matras.length} {theka.tradition === 'carnatic' ? 'aksharas' : 'matras'} ({theka.parsed.vibhags.map((v) => v.matras.length).join('+')})
            {theka.tradition === 'carnatic' && ' · mridangam'}
          </span>
          {theka.number === '' ? (
            <span class="tag tag--own">My theka</span>
          ) : (
            <span class={`tag ${theka.provenance === 'practice' ? 'tag--practice' : 'tag--traditional'}`}>
              {theka.provenance === 'practice' ? 'Practice pattern' : 'Traditional theka'}
            </span>
          )}
        </p>
        {theka.note && theka.number !== '' && <p class="note">{theka.note}</p>}
        <div class="actions">
          <button type="button" class="btn btn--small" onClick={() => chooseTablaTempo(theka.defaultTempo)}>
            Use suggested tempo ({theka.defaultTempo})
          </button>
          <a class="btn btn--small" href="#thekas">
            My thekas
          </a>
        </div>
      </div>

      <BeatDisplay
        reduceMotion={reducedMotion.value}
        theka={theka}
        resolve={(parsed) => THEKAS.find((x) => x.parsed === parsed) ?? userThekas.value.find((x) => x.parsed === parsed)}
        laya={laya}
        showBols={t.showBols}
        playing={isPlaying}
        now={() => engine.context?.currentTime ?? null}
        beats={() => tabla.recentBeats()}
        script={script}
      />

      <TempoControl
        tempo={t.tempo}
        thresholds={t.layaThresholds}
        matras={theka.parsed.matras.length}
        onChange={chooseTablaTempo}
      />

      <PracticePanel
        tempo={t.tempo}
        ramp={t.ramp}
        countIn={t.countIn}
        onRamp={(ramp) => update(() => ({ ramp }))}
        onCountIn={(countIn) => update(() => ({ countIn }))}
      />

      <LehraControl matras={theka.parsed.matras.length} lehra={t.lehra} onChange={(lehra) => update(() => ({ lehra }))} />

      <Slider
        label="Tabla volume"
        value={t.mix.volume}
        min={0}
        max={100}
        onChange={(volume) => update((c) => ({ mix: { ...c.mix, volume } }))}
      />

      <details class="more">
        <summary>Drums and tuning</summary>
        <div class="more__body">
          <Slider label="Dayan (right drum) level" value={t.dayan} min={0} max={100} onChange={(dayan) => update(() => ({ dayan }))} />
          <Slider label="Bayan (left drum) level" value={t.bayan} min={0} max={100} onChange={(bayan) => update(() => ({ bayan }))} />
          <Slider
            label="Bayan tuning"
            value={t.bayanTune}
            min={-BAYAN_TUNE_LIMIT}
            max={BAYAN_TUNE_LIMIT}
            onChange={(bayanTune) => update(() => ({ bayanTune: Math.round(bayanTune) }))}
            format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} st · ${bayanHz.toFixed(0)} Hz`}
          />
          <Slider
            label="Bayan glide (Ge)"
            value={t.bayanGlide}
            min={0}
            max={100}
            buttonStep={10}
            onChange={(bayanGlide) => update(() => ({ bayanGlide: Math.round(bayanGlide) }))}
            format={(v) => (v === 0 ? 'none' : `up ${Math.round(bayanBendCents(v))}¢`)}
          />
          <Switch
            label="Teep (tabla an octave higher)"
            checked={teepActive(tonic, t.teep)}
            disabled={!canTeep}
            onChange={(teep) => update(() => ({ teep }))}
          />
          <p class="note">
            Dayan tuned to Sa at {dayanHz.toFixed(1)} Hz.{' '}
            {forcedTeep
              ? `Below ${noteLabel(TEEP_FORCED_BELOW_MIDI)} a dayan can't be tuned to Sa itself, so teep is always on.`
              : canTeep
                ? 'Teep lifts the tabla an octave for low tonics, where it would otherwise sound very deep.'
                : `Teep is for tonics up to ${noteLabel(54)}; at ${noteLabel(tonic)} the tabla already sits in its natural range.`}
          </p>
          <Slider
            label="Natural variation"
            value={t.variation}
            min={0}
            max={100}
            onChange={(variation) => update(() => ({ variation }))}
            format={(v) => (v === 0 ? 'off (exact)' : String(v))}
          />
          <Switch label="Show bols" checked={t.showBols} onChange={(showBols) => update(() => ({ showBols }))} />
        </div>
      </details>
    </section>
  );
}
