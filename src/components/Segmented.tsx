import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ComponentChildren;
  /** The label's language, when it isn't the page's (English). */
  lang?: string;
}

export interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
}

/** A row of mutually exclusive choices, rendered as a radio group for assistive technology. */
export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  const name = useId();
  return (
    <fieldset class="segmented">
      <legend class="segmented__legend">{label}</legend>
      <div class="segmented__options">
        {options.map((o) => (
          <label key={o.value} class={`segmented__option${o.value === value ? ' is-selected' : ''}`}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
            />
            <span lang={o.lang}>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
