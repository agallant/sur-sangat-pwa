import { useId } from 'preact/hooks';
import { FINE_TUNE_LIMIT_CENTS, TONIC_MAX_MIDI, TONIC_MIN_MIDI, noteLabel, tonicChoices, tonicHz } from '../music/tuning/pitch';
import { settings, updateSettings } from '../state/store';
import { Slider } from './Slider';

function setPitch(change: Partial<{ tonic: number; cents: number }>) {
  updateSettings((s) => ({ ...s, pitch: { ...s.pitch, ...change } }));
}

/** Sa for every instrument: note (C3–F#4) and fine tuning in cents, with the frequency shown. */
export function PitchControl() {
  const id = useId();
  const { tonic, cents } = settings.value.pitch;
  const hz = tonicHz(tonic, cents);
  return (
    <div class="pitch">
      <div class="pitch__note">
        <label for={id} class="slider__label">
          Pitch (Sa)
        </label>
        <div class="pitch__row">
          <button
            type="button"
            class="btn btn--icon"
            aria-label="Lower pitch by a semitone"
            disabled={tonic <= TONIC_MIN_MIDI}
            onClick={() => setPitch({ tonic: tonic - 1 })}
          >
            ♭
          </button>
          <select
            id={id}
            class="select pitch__select"
            value={tonic}
            onChange={(e) => setPitch({ tonic: Number((e.currentTarget as HTMLSelectElement).value) })}
          >
            {tonicChoices().map((m) => (
              <option key={m} value={m}>
                {noteLabel(m)}
              </option>
            ))}
          </select>
          <button
            type="button"
            class="btn btn--icon"
            aria-label="Raise pitch by a semitone"
            disabled={tonic >= TONIC_MAX_MIDI}
            onClick={() => setPitch({ tonic: tonic + 1 })}
          >
            ♯
          </button>
          <output class="pitch__hz" aria-live="polite">
            {hz.toFixed(1)} Hz
          </output>
        </div>
      </div>
      <div class="pitch__fine">
        <Slider
          label="Fine tuning"
          value={cents}
          min={-FINE_TUNE_LIMIT_CENTS}
          max={FINE_TUNE_LIMIT_CENTS}
          onChange={(c) => setPitch({ cents: Math.round(c) })}
          format={(c) => (c === 0 ? '0 ¢' : `${c > 0 ? '+' : '−'}${Math.abs(c)} ¢`)}
        />
      </div>
    </div>
  );
}
