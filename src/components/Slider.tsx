import { useId } from 'preact/hooks';

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Step for the − / + buttons (defaults to `step`). */
  buttonStep?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  disabled?: boolean;
  /** Hide the visible label (it stays available to screen readers). */
  compactLabel?: boolean;
}

/**
 * A labelled range control with large − and + buttons, so fine adjustments are easy on a touch
 * screen where dragging a thumb by one step is fiddly.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  buttonStep,
  onChange,
  format = String,
  disabled,
  compactLabel,
}: SliderProps) {
  const id = useId();
  const bStep = buttonStep ?? step;
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Number(v.toFixed(6)))));
  const text = format(value);
  return (
    <div class="slider">
      <div class="slider__head">
        <label for={id} class={compactLabel ? 'visually-hidden' : 'slider__label'}>
          {label}
        </label>
        <output for={id} class="slider__value" aria-live="off">
          {text}
        </output>
      </div>
      <div class="slider__row">
        <button
          type="button"
          class="btn btn--icon"
          aria-label={`Decrease ${label}`}
          disabled={disabled || value <= min}
          onClick={() => set(value - bStep)}
        >
          −
        </button>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={text}
          onInput={(e) => set(Number((e.currentTarget as HTMLInputElement).value))}
        />
        <button
          type="button"
          class="btn btn--icon"
          aria-label={`Increase ${label}`}
          disabled={disabled || value >= max}
          onClick={() => set(value + bStep)}
        >
          +
        </button>
      </div>
    </div>
  );
}
