import { COUNT_IN_CHOICES, RAMP_EVERY_MAX, RAMP_STEP_MAX, TEMPO_MAX, TEMPO_MIN, type RampSettings } from '../../music/tabla/tempo';
import { Segmented } from '../Segmented';
import { Slider } from '../Slider';
import { Switch } from '../Switch';

export interface PracticePanelProps {
  tempo: number;
  ramp: RampSettings;
  countIn: number;
  onRamp: (ramp: RampSettings) => void;
  onCountIn: (countIn: number) => void;
}

function rampStatus(tempo: number, r: RampSettings): string {
  if (!r.on) return 'Off: the tempo stays where you set it.';
  if (tempo === r.target) return `At the target, ${r.target}. Set a new target to keep going.`;
  const dir = r.target > tempo ? '+' : '−';
  const steps = Math.ceil(Math.abs(r.target - tempo) / r.step);
  const cycles = steps * r.every;
  return `${tempo} → ${r.target}: ${dir}${r.step} at sam every ${r.every === 1 ? 'cycle' : `${r.every} cycles`}, about ${cycles} cycles to go.`;
}

/** Riyaz helpers for the tabla: a count-in before sam and a gradual tempo change. */
export function PracticePanel({ tempo, ramp, countIn, onRamp, onCountIn }: PracticePanelProps) {
  const set = (change: Partial<RampSettings>) => onRamp({ ...ramp, ...change });
  return (
    <details class="more">
      <summary>Practice{ramp.on ? ` · tempo to ${ramp.target}` : ''}</summary>
      <div class="more__body">
        <Segmented<string>
          label="Count-in before sam"
          value={String(countIn)}
          options={COUNT_IN_CHOICES.map((c) => ({ value: String(c), label: c === 0 ? 'Off' : `${c} matras` }))}
          onChange={(v) => onCountIn(Number(v))}
        />
        <p class="note">Light dayan strokes, one per matra, before the theka starts at sam.</p>
        <Switch
          label="Gradual tempo change"
          description="Steps the tempo at sam, for riyaz: start slow and build up."
          checked={ramp.on}
          onChange={(on) => set({ on })}
        />
        <Slider label="Step" value={ramp.step} min={1} max={RAMP_STEP_MAX} onChange={(step) => set({ step: Math.round(step) })} format={(v) => `${v} matras/min`} disabled={!ramp.on} />
        <Slider
          label="Every"
          value={ramp.every}
          min={1}
          max={RAMP_EVERY_MAX}
          onChange={(every) => set({ every: Math.round(every) })}
          format={(v) => (v === 1 ? '1 cycle' : `${v} cycles`)}
          disabled={!ramp.on}
        />
        <Slider
          label="Target tempo"
          value={ramp.target}
          min={TEMPO_MIN}
          max={TEMPO_MAX}
          buttonStep={10}
          onChange={(target) => set({ target: Math.round(target) })}
          disabled={!ramp.on}
        />
        <p class="note" role="status">
          {rampStatus(tempo, ramp)}
        </p>
      </div>
    </details>
  );
}
