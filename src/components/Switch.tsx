export interface SwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** An on/off setting with a full-width tap target. */
export function Switch({ label, description, checked, onChange, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      class="switch"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span class="switch__text">
        <span class="switch__label">{label}</span>
        {description && <span class="switch__desc">{description}</span>}
      </span>
      <span class="switch__track" aria-hidden="true">
        <span class="switch__thumb" />
      </span>
    </button>
  );
}
