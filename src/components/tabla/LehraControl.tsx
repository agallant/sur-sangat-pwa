import { useId } from 'preact/hooks';
import { lehraById, lehrasFor } from '../../music/lehra/lehra';
import { Slider } from '../Slider';

interface Props {
  matras: number;
  lehra: { id: string; volume: number };
  onChange: (lehra: { id: string; volume: number }) => void;
}

/** Picks the lehra for the current cycle length and sets its level. */
export function LehraControl({ matras, lehra, onChange }: Props) {
  const id = useId();
  const choices = lehrasFor(matras);
  const chosen = lehraById(lehra.id);
  const fits = chosen !== undefined && chosen.matras === matras;
  return (
    <div class="lehra">
      <label for={id} class="slider__label">
        Lehra
      </label>
      <select id={id} class="select" value={chosen ? lehra.id : 'off'} onChange={(e) => onChange({ ...lehra, id: e.currentTarget.value })}>
        <option value="off">Off</option>
        {/* A saved melody of another length stays selected (and silent), so choosing Off clears it. */}
        {chosen && !fits && (
          <option value={chosen.id} disabled>
            {chosen.name} (silent: {chosen.matras} matras)
          </option>
        )}
        {choices.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      {chosen && !fits && (
        <p class="note">
          {chosen.name} has {chosen.matras} matras, so it is silent with this {matras}-matra theka.
        </p>
      )}
      {choices.length === 0 && <p class="note">No lehra fits a {matras}-matra cycle yet.</p>}
      {fits && (
        <>
          <p class="theka-info">
            <span class="lehra__notes">{chosen.notation}</span>
            <span class="tag tag--practice">Practice melody</span>
          </p>
          <p class="note">An original melody in raga {chosen.raga}, written for practice. It is not a traditional lehra.</p>
          <Slider label="Lehra level" value={lehra.volume} min={0} max={100} onChange={(volume) => onChange({ ...lehra, volume })} />
        </>
      )}
    </div>
  );
}
