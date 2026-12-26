import { useEffect, useRef } from 'preact/hooks';
import type { TanpuraPluck } from '../../instruments/tanpura/TanpuraInstrument';
import type { Script } from '../../music/script';
import type { StringTuning } from '../../music/tanpura/strings';
import { SwaraName } from '../SwaraName';

export interface StringDisplayProps {
  tunings: StringTuning[];
  levels: number[];
  playing: boolean;
  /** The audio clock, or null before audio starts. */
  now: () => number | null;
  plucks: () => readonly TanpuraPluck[];
  /** Reduced motion: a plucked string lights steadily instead of glowing and fading. */
  reduceMotion: boolean;
  /** The script swara names are written in. */
  script?: Script;
}

/**
 * The four strings, each lighting up exactly when its pluck sounds (read from the audio clock in
 * an animation frame loop, not from timers, so the light matches what you hear). Updates the DOM
 * directly instead of re-rendering through Preact: this runs 60+ times a second.
 */
export function StringDisplay({ tunings, levels, playing, now, plucks, reduceMotion, script = 'latin' }: StringDisplayProps) {
  const refs = useRef<(HTMLLIElement | null)[]>([]);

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
          const sounding = age >= 0 && Number.isFinite(age);
          const glow = !sounding ? 0 : reduceMotion ? (age < 1.2 ? 1 : 0) : Math.max(0, 1 - age / 1.2);
          el.style.setProperty('--glow', glow.toFixed(3));
        });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing, tunings.length, reduceMotion]);

  return (
    <ul class="strings" aria-label="Strings and their tuning">
      {tunings.map((t, i) => (
        <li
          key={i}
          class={`strings__string${t.hz === null ? ' is-off' : ''}`}
          ref={(el) => {
            refs.current[i] = el;
          }}
          style={{ '--level': String((levels[i] ?? 0) / 100) }}
        >
          <span class="strings__line" aria-hidden="true" />
          <span class="strings__label">
            <SwaraName label={t.label} script={script} />
          </span>
          <span class="strings__hz">
            {t.hz === null ? (
              <>
                <span aria-hidden="true">—</span>
                <span class="visually-hidden">off</span>
              </>
            ) : (
              <>
                {t.hz.toFixed(1)}
                <span class="visually-hidden"> Hz</span>
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
