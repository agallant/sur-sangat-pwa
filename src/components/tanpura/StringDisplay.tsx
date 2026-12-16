import { useEffect, useRef } from 'preact/hooks';
import type { TanpuraPluck } from '../../instruments/tanpura/TanpuraInstrument';
import type { StringTuning } from '../../music/tanpura/strings';

export interface StringDisplayProps {
  tunings: StringTuning[];
  levels: number[];
  playing: boolean;
  /** The audio clock, or null before audio starts. */
  now: () => number | null;
  plucks: () => readonly TanpuraPluck[];
}

/**
 * The four strings, each lighting up exactly when its pluck sounds (read from the audio clock in
 * an animation frame loop, not from timers, so the light matches what you hear). Updates the DOM
 * directly instead of re-rendering through Preact: this runs 60+ times a second.
 */
export function StringDisplay({ tunings, levels, playing, now, plucks }: StringDisplayProps) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (!playing) {
      refs.current.forEach((el) => el?.style.setProperty('--glow', '0'));
      return;
    }
    let frame = 0;
    const loop = () => {
      const t = now();
      if (t !== null) {
        const last = new Array<number>(tunings.length).fill(-Infinity);
        for (const p of plucks()) if (p.time <= t) last[p.string] = p.time;
        refs.current.forEach((el, i) => {
          if (!el) return;
          const age = t - last[i]!;
          const glow = age >= 0 && Number.isFinite(age) ? Math.max(0, 1 - age / 1.2) : 0;
          el.style.setProperty('--glow', glow.toFixed(3));
        });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing, tunings.length]);

  return (
    <div class="strings" aria-hidden="true">
      {tunings.map((t, i) => (
        <div
          key={i}
          class={`strings__string${t.hz === null ? ' is-off' : ''}`}
          ref={(el) => {
            refs.current[i] = el;
          }}
          style={{ '--level': String((levels[i] ?? 0) / 100) }}
        >
          <span class="strings__line" />
          <span class="strings__label">{t.label}</span>
          <span class="strings__hz">{t.hz === null ? '—' : `${t.hz.toFixed(1)}`}</span>
        </div>
      ))}
    </div>
  );
}
