import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

export interface RepeatButtonProps {
  onStep: () => void;
  label: string;
  disabled?: boolean;
  class?: string;
  children: ComponentChildren;
}

const FIRST_REPEAT_MS = 420;
const REPEAT_MS = 70;

/**
 * A button that steps once when tapped and keeps stepping while held (as on hardware with
 * long-press), for walking a value across a wide range. Keyboard activation steps once per press.
 */
export function RepeatButton({ onStep, label, disabled, class: cls = 'btn', children }: RepeatButtonProps) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const step = useRef(onStep);
  step.current = onStep;

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled]);

  const repeat = () => {
    step.current();
    timer.current = setTimeout(repeat, REPEAT_MS);
  };

  return (
    <button
      type="button"
      class={cls}
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        (e.currentTarget as HTMLButtonElement).setPointerCapture?.(e.pointerId);
        stop();
        step.current();
        timer.current = setTimeout(repeat, FIRST_REPEAT_MS);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // Pointer presses were handled on pointerdown; this is a keyboard press (Enter/Space).
        if (e.detail === 0) step.current();
      }}
    >
      {children}
    </button>
  );
}
