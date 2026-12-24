import { useId, useRef, useState } from 'preact/hooks';
import {
  LAYA_LABELS,
  TEMPO_COARSE_STEP,
  TEMPO_FINE_STEP,
  TEMPO_MAX,
  TEMPO_MIN,
  TEMPO_PRESETS,
  TAP_RESET_S,
  clampTempo,
  layaFor,
  layaRange,
  tapTempo,
  type LayaThresholds,
} from '../../music/tabla/tempo';
import { RepeatButton } from '../RepeatButton';

export interface TempoControlProps {
  tempo: number;
  thresholds: LayaThresholds;
  /** Matras in one cycle of the current theka, for the cycle length. */
  matras: number;
  onChange: (tempo: number) => void;
}

/**
 * Tempo in matras per minute: −10/−1/+1/+10 buttons (hold to keep going), a slider for big moves,
 * and quick picks. Changes apply while playing, without restarting the cycle.
 */
function formatCycle(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}

export function TempoControl({ tempo, thresholds, matras, onChange }: TempoControlProps) {
  const id = useId();
  const laya = layaFor(tempo, thresholds);
  const range = layaRange(laya, thresholds);
  const set = (v: number) => onChange(clampTempo(v));
  const cycle = (matras * 60) / tempo;
  const taps = useRef<number[]>([]);
  const [tapHint, setTapHint] = useState('');
  /** A key press is in progress, so the click it may cause isn't a second tap. */
  const keyPress = useRef(false);
  const tap = (e: Event) => {
    const now = e.timeStamp / 1000;
    const list = taps.current;
    if (list.length > 0 && now - list[list.length - 1]! > TAP_RESET_S) list.length = 0;
    list.push(now);
    if (list.length > 8) list.shift();
    const t = tapTempo(list);
    if (t === null) setTapHint('Keep tapping on the beat');
    else {
      setTapHint(`Tapped ${t}`);
      set(t);
    }
  };
  return (
    <div class="tempo" role="group" aria-labelledby={`${id}-label`}>
      <div class="tempo__head">
        <span id={`${id}-label`} class="slider__label">
          Tempo
        </span>
        <span class={`laya laya--${laya}`}>
          {LAYA_LABELS[laya]}
          <span class="laya__range">
            {' '}
            ({range.max === null ? `${range.min}+` : `${range.min}–${range.max}`})
          </span>
        </span>
      </div>
      <div class="tempo__readout">
        <RepeatButton label={`Slower by ${TEMPO_COARSE_STEP}`} disabled={tempo <= TEMPO_MIN} onStep={() => set(tempo - TEMPO_COARSE_STEP)} class="btn btn--icon">
          −{TEMPO_COARSE_STEP}
        </RepeatButton>
        <RepeatButton label={`Slower by ${TEMPO_FINE_STEP}`} disabled={tempo <= TEMPO_MIN} onStep={() => set(tempo - TEMPO_FINE_STEP)} class="btn btn--icon">
          −
        </RepeatButton>
        <output class="tempo__value" for={`${id}-range`} aria-live="polite">
          <span class="tempo__number">{tempo}</span>
          <span class="tempo__unit">matras/min · BPM</span>
        </output>
        <RepeatButton label={`Faster by ${TEMPO_FINE_STEP}`} disabled={tempo >= TEMPO_MAX} onStep={() => set(tempo + TEMPO_FINE_STEP)} class="btn btn--icon">
          +
        </RepeatButton>
        <RepeatButton label={`Faster by ${TEMPO_COARSE_STEP}`} disabled={tempo >= TEMPO_MAX} onStep={() => set(tempo + TEMPO_COARSE_STEP)} class="btn btn--icon">
          +{TEMPO_COARSE_STEP}
        </RepeatButton>
      </div>
      <label class="visually-hidden" for={`${id}-range`}>
        Tempo in matras per minute
      </label>
      <input
        id={`${id}-range`}
        class="tempo__range"
        type="range"
        min={TEMPO_MIN}
        max={TEMPO_MAX}
        step={1}
        value={tempo}
        aria-valuetext={`${tempo} matras per minute, ${LAYA_LABELS[laya]}`}
        onInput={(e) => set(Number((e.currentTarget as HTMLInputElement).value))}
      />
      <p class="tempo__meta">
        {(60 / tempo).toFixed(2)} s per matra · cycle {formatCycle(cycle)}
      </p>
      <div class="tempo__tap">
        <button
          type="button"
          class="btn tempo__tap-btn"
          // Taps are timed on press, not release: pointerdown for touch and mouse (primary only, so a
          // second finger or a right-click doesn't count), keydown for Enter and Space.
          onPointerDown={(e) => e.button === 0 && e.isPrimary && tap(e)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            keyPress.current = true;
            // Holding the key repeats keydown; only a new press is a tap.
            if (!e.repeat) tap(e);
          }}
          onKeyUp={() => setTimeout(() => (keyPress.current = false))}
          onClick={(e) => {
            // A click with no pointer press behind it (detail 0) and no key press either comes from
            // assistive input that only sends clicks: count it as a tap.
            if (e.detail === 0 && !keyPress.current) tap(e);
          }}
        >
          Tap tempo
        </button>
        <span class="note" aria-live="polite">
          {tapHint || 'Tap on the beat a few times'}
        </span>
      </div>
      <div class="chips" role="group" aria-label="Tempo presets">
        {TEMPO_PRESETS.map((p) => (
          <button key={p} type="button" class={`chip${p === tempo ? ' is-on' : ''}`} aria-pressed={p === tempo} onClick={() => set(p)}>
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}
