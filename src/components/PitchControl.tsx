import { useId } from 'preact/hooks';
import {
  DEFAULT_REFERENCE_A4,
  FINE_TUNE_LIMIT_CENTS,
  REFERENCE_A4_MAX,
  REFERENCE_A4_MIN,
  TONIC_MAX_MIDI,
  TONIC_MIN_MIDI,
  noteLabel,
  saHz,
  tonicChoices,
  type Temperament,
  type Tuning,
} from '../music/tuning/pitch';
import { settings, updateSettings } from '../state/store';
import { Segmented } from './Segmented';
import { Slider } from './Slider';

function setPitch(change: Partial<Tuning>) {
  updateSettings((s) => ({ ...s, pitch: { ...s.pitch, ...change } }));
}

/**
 * Sa for every instrument: note (A2–B4) and fine tuning in cents, with the frequency shown, plus
 * the concert pitch the note names refer to and how intervals are tuned.
 */
export function PitchControl() {
  const id = useId();
  const pitch = settings.value.pitch;
  const { tonic, cents, referenceA4, temperament } = pitch;
  const hz = saHz(pitch);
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
      <details class="more pitch__tuning">
        <summary>
          Tuning{referenceA4 !== DEFAULT_REFERENCE_A4 || temperament !== 'just' ? ` · A = ${referenceA4} Hz, ${temperament === 'just' ? 'pure' : 'equal'}` : ''}
        </summary>
        <div class="more__body">
          <Slider
            label="Concert pitch (A)"
            value={referenceA4}
            min={REFERENCE_A4_MIN}
            max={REFERENCE_A4_MAX}
            onChange={(a) => setPitch({ referenceA4: Math.round(a) })}
            format={(a) => `${a} Hz${a === DEFAULT_REFERENCE_A4 ? ' (standard)' : ''}`}
          />
          <p class="note">
            The frequency the note names refer to. Change it to match a harmonium or another
            instrument tuned away from A = 440 Hz.
          </p>
          <Segmented<Temperament>
            label="Intervals"
            value={temperament}
            options={[
              { value: 'just', label: 'Pure (just)' },
              { value: 'equal', label: 'Equal-tempered' },
            ]}
            onChange={(t) => setPitch({ temperament: t })}
          />
          <p class="note">
            Pure tunes Pa and Ma to the exact 3:2 and 4:3 a tanpura is tuned to by ear. Equal
            temperament matches a harmonium or keyboard; Pa sits 2 cents lower.
          </p>
        </div>
      </details>
    </div>
  );
}
