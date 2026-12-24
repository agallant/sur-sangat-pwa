import { useEffect, useRef, useState } from 'preact/hooks';
import type { Theka } from '../../music/tabla/catalog';
import { angaName, kriyaLabel, kriyas, parseAngas, type Anga, type Kriya } from '../../music/tabla/carnatic';
import type { ParsedTheka } from '../../music/tabla/notation';
import type { BeatEvent } from '../../music/tabla/sequencer';
import { LAYA_PULSES, type Laya } from '../../music/tabla/tempo';
import { matraText, scriptLang, taalText, type Script } from '../../music/script';

/** Selected thekas remembered, so a beat from one chosen a moment ago can still be shown. */
const RECENT_THEKAS = 4;

export interface BeatDisplayProps {
  /** The selected theka. While playing, the display switches to it when its first beat sounds. */
  theka: Theka;
  /** Finds the theka a beat belongs to (the library), for a switch made before this mounted. */
  resolve: (parsed: ParsedTheka) => Theka | undefined;
  laya: Laya;
  showBols: boolean;
  playing: boolean;
  /** The audio clock, or null before audio starts. */
  now: () => number | null;
  beats: () => readonly BeatEvent[];
  /** Keeps the beat light steady instead of flashing; the current matra still moves. */
  reduceMotion?: boolean;
  /** Script for the bols and the taal name. */
  script?: Script;
}


function markerLabel(marker: string, first: boolean): string {
  if (first) return marker === '0' ? 'Sam (khali)' : 'Sam';
  if (marker === '0') return 'Khali';
  return `Tali ${marker}`;
}

/**
 * The cycle: every matra in its vibhag, with sam, tali and khali marked and the bols underneath.
 * While playing, the current matra lights up and the beat light pulses (8, 4, 2 or 1 times per
 * matra, by laya), driven from the audio clock in an animation frame loop so what you see matches
 * what you hear. Updates the DOM directly: this runs every frame.
 *
 * A theka chosen while playing starts at the next matra, so until then the cycle shown stays the
 * one you hear, and the display changes over with the new theka's first beat.
 */
export function BeatDisplay({ theka: selected, resolve, laya, showBols, playing, now, beats, reduceMotion = false, script = 'latin' }: BeatDisplayProps) {
  const cells = useRef<(HTMLLIElement | null)[]>([]);
  const light = useRef<HTMLSpanElement | null>(null);
  const counter = useRef<HTMLSpanElement | null>(null);
  const recent = useRef<Theka[]>([]);
  // Mounted while playing (back from another screen): start from the theka that is sounding.
  const [audible, setAudible] = useState<Theka>(() => {
    const t = playing ? now() : null;
    const sounding = t === null ? undefined : beats().filter((b) => b.time <= t).at(-1)?.theka;
    return (sounding && resolve(sounding)) || selected;
  });
  const pulses = LAYA_PULSES[laya];
  const lookup = useRef(resolve);
  lookup.current = resolve;

  if (recent.current[recent.current.length - 1] !== selected) {
    recent.current = [...recent.current.filter((t) => t !== selected), selected].slice(-RECENT_THEKAS);
  }
  // Stopped, nothing is audible: show the selection straight away.
  const theka = playing ? audible : selected;
  useEffect(() => {
    if (!playing) setAudible(selected);
  }, [playing, selected]);
  const { parsed } = theka;

  useEffect(() => {
    let current = -1;
    let currentCycle = -1;
    /** Shows a cell's own bols again after an ending variation showed its bols there. */
    const restore = () => {
      for (const cell of cells.current) {
        if (!cell?.classList.contains('is-varied')) continue;
        cell.classList.remove('is-varied');
      }
    };
    const show = (matra: number, pulse: number, cycle: number, beat?: BeatEvent) => {
      // A new cycle is a new beat even on the same matra (a one-matra cycle, or frames that skipped sam).
      if (matra !== current || cycle !== currentCycle) {
        cells.current[current]?.classList.remove('is-current');
        const cell = cells.current[matra];
        cell?.classList.add('is-current');
        if (matra < 0 || cycle !== currentCycle) restore();
        // An ending variation plays other bols here: show what is heard.
        if (cell && beat?.varied) {
          cell.classList.add('is-varied');
          // Preact leaves this span's contents alone (it renders it empty), so it's safe to fill here.
          const alt = cell.querySelector<HTMLElement>('.matra__alt');
          if (alt) alt.textContent = matraText(beat.bols, script);
        }
        current = matra;
        currentCycle = cycle;
      }
      light.current?.style.setProperty('--pulse', pulse.toFixed(3));
      light.current?.classList.toggle('is-sam', matra === 0 && pulse > 0);
      if (counter.current) counter.current.textContent = matra < 0 ? '—' : `${matra + 1} / ${parsed.matras.length}${cycle > 0 ? ` · cycle ${cycle + 1}` : ''}`;
    };
    if (!playing) {
      show(-1, 0, 0);
      return;
    }
    let frame = 0;
    const loop = () => {
      const t = now();
      if (t !== null) {
        let beat: BeatEvent | null = null;
        for (const b of beats()) {
          if (b.time <= t) beat = b;
          else break;
        }
        if (beat && beat.theka !== parsed) {
          // The beat sounding now is from another theka: a switch just became audible, or this
          // display mounted while a switch was still waiting.
          const sounding = beat.theka;
          // Selections made here first (an edited theka may have left the library), then the library.
          const match = recent.current.find((x) => x.parsed === sounding) ?? lookup.current(sounding);
          setAudible(match ?? recent.current[recent.current.length - 1]!);
          beat = null;
        }
        if (beat) {
          const phase = Math.min(0.999, (t - beat.time) / beat.duration);
          const sub = (phase * pulses) % 1;
          // Each pulse flashes and fades over its first half; with reduced motion the light stays on.
          const pulse = reduceMotion ? 1 : Math.max(0, 1 - sub * 2);
          show(beat.matra, pulse, beat.cycle, beat);
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      show(-1, 0, 0);
    };
    // showBols: the ending's bols span mounts empty when bols are turned on, so start again and fill it.
  }, [playing, parsed, pulses, reduceMotion, showBols, script]);

  cells.current.length = parsed.matras.length;
  // A Carnatic tala: its angas name the sections, and each akshara shows its hand gesture.
  const angas: Anga[] | null = theka.angas ? parseAngas(theka.angas) : null;
  const gestures: Kriya[] | null = angas ? kriyas(angas) : null;
  const beatWord = angas ? 'aksharas' : 'matras';
  let index = 0;
  return (
    <div class="beats">
      <div class="beats__status" aria-hidden="true">
        <span class="beats__light" ref={light} />
        <span class="beats__counter" ref={counter}>
          —
        </span>
      </div>
      <ol class="beats__vibhags" aria-label={`${taalText(theka.taal, script)}: ${parsed.matras.length} ${beatWord} in ${parsed.vibhags.map((v) => v.matras.length).join(' + ')}`}>
        {parsed.vibhags.map((v, vi) => (
          <li key={vi} class={`vibhag vibhag--${v.marker === '0' ? 'khali' : vi === 0 ? 'sam' : 'tali'}`}>
            {angas ? (
              <span class="vibhag__marker vibhag__marker--anga">{(vi === 0 ? 'Sam · ' : '') + angaName(angas[vi]!)}</span>
            ) : (
              <span class="vibhag__marker" title={markerLabel(v.marker, vi === 0)}>
                <span aria-hidden="true">{vi === 0 && v.marker === 'X' ? 'X' : v.marker}</span>
                <span class="visually-hidden">{markerLabel(v.marker, vi === 0)}</span>
              </span>
            )}
            <ol class="vibhag__matras">
              {v.matras.map((m) => {
                const i = index++;
                return (
                  <li
                    key={i}
                    class="matra"
                    ref={(el) => {
                      cells.current[i] = el;
                    }}
                  >
                    <span class="matra__num">{i + 1}</span>
                    {gestures?.[i] && (
                      <span class="matra__kriya">
                        <span aria-hidden="true">{kriyaLabel(gestures[i]).short}</span>
                        <span class="visually-hidden">{kriyaLabel(gestures[i]).spoken}</span>
                      </span>
                    )}
                    {showBols && (
                      <span class="matra__bols" lang={scriptLang(script)}>
                        {matraText(
                          m.bols.map((b) => b.bol),
                          script,
                        )}
                      </span>
                    )}
                    {showBols && <span class="matra__bols matra__alt" lang={scriptLang(script)} />}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}
