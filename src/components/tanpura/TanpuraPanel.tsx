import { useSignal } from '@preact/signals';
import { engine, engineState, tanpura } from '../../app/engine';
import type { TanpuraConfig } from '../../music/tanpura/config';
import {
  MAX_STEPS,
  MAX_STEP_COUNTS,
  PRESET_PATTERNS,
  SPEED_MAX,
  SPEED_MIN,
  STYLE_LABEL,
  countSeconds,
  cycleCounts,
  patternFor,
  type PluckStep,
  type PluckStyle,
} from '../../music/tanpura/pattern';
import { swaraLabel } from '../../music/script';
import { FIRST_STRING_LABEL, FIRST_STRING_OPTIONS, STRING_COUNT, tuneStrings, type FirstString } from '../../music/tanpura/strings';
import { saHz } from '../../music/tuning/pitch';
import { reducedMotion } from '../../services/motion';
import { settings, updateSettings } from '../../state/store';
import { Segmented } from '../Segmented';
import { Slider } from '../Slider';
import { StringDisplay } from './StringDisplay';

type TanpuraSettings = TanpuraConfig & { mix: { volume: number; muted: boolean } };

function update(change: (t: TanpuraSettings) => Partial<TanpuraSettings>) {
  updateSettings((s) => ({ ...s, tanpura: { ...s.tanpura, ...change(s.tanpura) } }));
}

const STRING_NAMES = ['1st string', '2nd string (Sa)', '3rd string (Sa)', '4th string (low Sa)'];

function PatternEditor({ steps }: { steps: PluckStep[] }) {
  const problem = useSignal('');
  /** Saves the pattern, or refuses it (returning false) when it would leave only rests. */
  const set = (next: PluckStep[]): boolean => {
    // A pattern of only rests would be replaced by the default on save: keep the player's steps.
    if (!next.some((s) => s.string !== null)) {
      problem.value = 'A pattern needs at least one plucked string, so that change was not made.';
      return false;
    }
    problem.value = '';
    update(() => ({ customPattern: next }));
    return true;
  };
  return (
    <div class="pattern">
      <p class="note">
        Each step plucks a string (or rests), then rings for 1–{MAX_STEP_COUNTS} counts before the
        next step.
      </p>
      <p class="note note--error" role="status">
        {problem.value}
      </p>
      <ol class="pattern__steps">
        {steps.map((step, i) => (
          <li key={i} class="pattern__step">
            <span class="pattern__num" aria-hidden="true">
              {i + 1}
            </span>
            <label class="visually-hidden" for={`step-string-${i}`}>
              Step {i + 1} string
            </label>
            <select
              id={`step-string-${i}`}
              class="select"
              value={step.string === null ? 'rest' : String(step.string)}
              onChange={(e) => {
                const select = e.currentTarget as HTMLSelectElement;
                const v = select.value;
                const ok = set(steps.map((s, j) => (j === i ? { ...s, string: v === 'rest' ? null : Number(v) } : s)));
                // Refused: nothing re-renders (the pattern didn't change), so put the choice back.
                if (!ok) select.value = step.string === null ? 'rest' : String(step.string);
              }}
            >
              {STRING_NAMES.map((name, s) => (
                <option key={s} value={s}>
                  {name}
                </option>
              ))}
              <option value="rest">Rest</option>
            </select>
            <label class="visually-hidden" for={`step-counts-${i}`}>
              Step {i + 1} length in counts
            </label>
            <select
              id={`step-counts-${i}`}
              class="select pattern__counts"
              value={step.counts}
              onChange={(e) => {
                const counts = Number((e.currentTarget as HTMLSelectElement).value);
                set(steps.map((s, j) => (j === i ? { ...s, counts } : s)));
              }}
            >
              {Array.from({ length: MAX_STEP_COUNTS }, (_, k) => (
                <option key={k} value={k + 1}>
                  {k + 1} {k === 0 ? 'count' : 'counts'}
                </option>
              ))}
            </select>
            <button
              type="button"
              class="btn btn--icon"
              aria-label={`Remove step ${i + 1}`}
              disabled={steps.length <= 1}
              onClick={() => set(steps.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </li>
        ))}
      </ol>
      <div class="actions">
        <button
          type="button"
          class="btn"
          disabled={steps.length >= MAX_STEPS}
          onClick={() => set([...steps, { string: 1, counts: 1 }])}
        >
          Add step
        </button>
        <button type="button" class="btn" onClick={() => set(PRESET_PATTERNS.hindustani.map((s) => ({ ...s })))}>
          Start from Hindustani
        </button>
        <button type="button" class="btn" onClick={() => set(PRESET_PATTERNS.carnatic.map((s) => ({ ...s })))}>
          Start from Carnatic
        </button>
      </div>
    </div>
  );
}

export function TanpuraPanel() {
  const t = settings.value.tanpura;
  const { playing, starting } = engineState.value;
  const isPlaying = playing.has('tanpura');
  const isStarting = starting.has('tanpura');
  const { pitch } = settings.value;
  const script = settings.value.display.script;
  const tunings = tuneStrings(saHz(pitch), t.firstString, pitch.temperament).map((s) => ({ ...s, label: swaraLabel(s.label, script) }));
  const pattern = patternFor(t.style, t.customPattern);
  const cycle = cycleCounts(pattern) * countSeconds(t.speed);

  return (
    <section class="panel instrument" aria-labelledby="tanpura-title">
      <div class="panel__head">
        <h2 id="tanpura-title" class="panel__title">
          Tanpura
        </h2>
        <span class={`badge ${isPlaying ? 'badge--running' : isStarting ? 'badge--starting' : 'badge--idle'}`} role="status">
          <span class="badge__dot" aria-hidden="true" />
          {isPlaying ? 'Playing' : isStarting ? 'Preparing strings…' : 'Stopped'}
        </span>
      </div>

      <div class="instrument__transport">
        <button
          type="button"
          class={`btn btn--play${isPlaying ? ' is-playing' : ''}`}
          aria-pressed={isPlaying}
          onClick={() => void engine.toggle('tanpura')}
        >
          {isPlaying || isStarting ? 'Stop tanpura' : 'Play tanpura'}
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

      <StringDisplay
        tunings={tunings}
        levels={t.levels}
        playing={isPlaying}
        now={() => engine.context?.currentTime ?? null}
        plucks={() => tanpura.recentPlucks()}
        reduceMotion={reducedMotion.value}
      />

      <Slider
        label="Tanpura volume"
        value={t.mix.volume}
        min={0}
        max={100}
        onChange={(volume) => update((c) => ({ mix: { ...c.mix, volume } }))}
      />

      <Segmented<FirstString>
        label="First string"
        value={t.firstString}
        options={FIRST_STRING_OPTIONS.map((v) => ({ value: v, label: swaraLabel(FIRST_STRING_LABEL[v], script) }))}
        onChange={(firstString) => update(() => ({ firstString }))}
      />

      <Segmented<PluckStyle>
        label="Plucking style"
        value={t.style}
        options={(['hindustani', 'carnatic', 'custom'] as const).map((v) => ({ value: v, label: STYLE_LABEL[v] }))}
        onChange={(style) => update(() => ({ style }))}
      />

      <Slider
        label="Pluck speed"
        value={t.speed}
        min={SPEED_MIN}
        max={SPEED_MAX}
        onChange={(speed) => update(() => ({ speed: Math.round(speed) }))}
        format={(v) => `${v}/min · cycle ${cycle.toFixed(1)} s`}
      />

      {t.style === 'custom' && <PatternEditor steps={t.customPattern} />}

      <details class="more">
        <summary>Strings and tone</summary>
        <div class="more__body">
          {Array.from({ length: STRING_COUNT }, (_, i) => (
            <Slider
              key={i}
              label={`${STRING_NAMES[i]} level`}
              value={t.levels[i] ?? 0}
              min={0}
              max={100}
              onChange={(v) => update((c) => ({ levels: c.levels.map((l, j) => (j === i ? v : l)) }))}
            />
          ))}
          <Slider
            label="Sustain"
            value={t.sustain}
            min={0}
            max={100}
            onChange={(sustain) => update(() => ({ sustain }))}
          />
          <Slider
            label="Tone"
            value={t.tone}
            min={-100}
            max={100}
            buttonStep={10}
            onChange={(tone) => update(() => ({ tone }))}
            format={(v) => (v === 0 ? 'neutral' : v < 0 ? `warm ${-v}` : `bright ${v}`)}
          />
          <Slider
            label="Jawari (buzz)"
            value={t.jawari}
            min={0}
            max={100}
            onChange={(jawari) => update(() => ({ jawari }))}
          />
        </div>
      </details>
    </section>
  );
}
