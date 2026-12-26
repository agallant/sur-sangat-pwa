import { useSignal } from '@preact/signals';
import { StorageWarning } from '../components/StorageWarning';
import { THEKAS } from '../music/tabla/catalog';
import { KNOWN_BOLS } from '../music/tabla/bols';
import { NotationError, parseTheka, type ParsedTheka } from '../music/tabla/notation';
import { TEMPO_MAX, TEMPO_MIN, clampTempo } from '../music/tabla/tempo';
import { MAX_NAME_LENGTH, MAX_USER_THEKAS, normalizeNotation, userThekaProblem, withSuffix, type UserTheka } from '../state/library';
import { deleteUserTheka, findTheka, library, saveUserTheka, settings, updateSettings } from '../state/store';
import { shareTheka } from '../state/share';
import { SharePanel } from '../components/share/SharePanel';

interface Draft {
  id?: string;
  name: string;
  taal: string;
  notation: string;
  markers: string;
  tempo: number;
}

const EMPTY: Draft = { name: '', taal: '', notation: 'Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha', markers: 'X 2 0 3', tempo: 100 };

/** The same check saving and reloading use (userThekaProblem), plus the cycle for the summary. */
function check(d: Draft): { parsed: ParsedTheka | null; error: string | null } {
  const markers = d.markers.trim().split(/\s+/);
  const error = userThekaProblem(d.notation, markers);
  return error ? { parsed: null, error } : { parsed: parseTheka(normalizeNotation(d.notation), markers), error: null };
}

function Editor({ draft, onDone }: { draft: Draft; onDone: (message: string) => void }) {
  const d = useSignal<Draft>(draft);
  const set = (patch: Partial<Draft>) => (d.value = { ...d.value, ...patch });
  const { parsed, error } = check(d.value);
  const nameMissing = d.value.name.trim() === '';
  return (
    <form
      class="panel editor"
      aria-labelledby="editor-title"
      onSubmit={(e) => {
        e.preventDefault();
        if (!parsed || nameMissing) return;
        let id: string | null;
        try {
          id = saveUserTheka({
            id: d.value.id,
            name: d.value.name,
            taal: d.value.taal || d.value.name,
            notation: d.value.notation,
            markers: d.value.markers.trim().split(/\s+/),
            defaultTempo: clampTempo(d.value.tempo),
          });
        } catch (e) {
          // The live check above uses the same rules, so this only guards against surprises.
          onDone(e instanceof NotationError ? `Not saved: ${e.message}` : 'Not saved: the notation could not be read.');
          return;
        }
        if (id === null) onDone(`You already have ${MAX_USER_THEKAS} thekas. Delete one to add another.`);
        else onDone(`Saved "${d.value.name.trim()}".`);
      }}
    >
      <h2 id="editor-title" class="panel__title">
        {d.value.id ? 'Edit theka' : 'New theka'}
      </h2>
      <div class="field">
        <label class="slider__label" for="theka-name">
          Name
        </label>
        <input id="theka-name" class="input" required maxLength={MAX_NAME_LENGTH} value={d.value.name} onInput={(e) => set({ name: (e.currentTarget as HTMLInputElement).value })} />
      </div>
      <div class="field">
        <label class="slider__label" for="theka-taal">
          Taal (optional)
        </label>
        <input id="theka-taal" class="input" maxLength={MAX_NAME_LENGTH} value={d.value.taal} onInput={(e) => set({ taal: (e.currentTarget as HTMLInputElement).value })} />
      </div>
      <div class="field">
        <label class="slider__label" for="theka-notation">
          Bols
        </label>
        <textarea
          id="theka-notation"
          class="input editor__notation"
          rows={4}
          spellcheck={false}
          autocapitalize="off"
          aria-describedby="notation-help notation-status"
          aria-invalid={error ? 'true' : undefined}
          value={d.value.notation}
          onInput={(e) => set({ notation: (e.currentTarget as HTMLTextAreaElement).value })}
        />
        <p id="notation-help" class="note">
          <code>|</code> between vibhags, spaces between matras. Several bols in one matra form one
          word (<code>DhaGe</code>, <code>TiRaKiTa</code>). <code>S</code> is a rest. Add{' '}
          <code>^</code> to accent a bol or <code>_</code> to play it softly.
        </p>
      </div>
      <div class="field">
        <label class="slider__label" for="theka-markers">
          Vibhag markers
        </label>
        <input
          id="theka-markers"
          class="input"
          value={d.value.markers}
          aria-describedby="markers-help notation-status"
          aria-invalid={error ? 'true' : undefined}
          onInput={(e) => set({ markers: (e.currentTarget as HTMLInputElement).value })}
        />
        <p id="markers-help" class="note">
          One per vibhag: <code>X</code> for sam, <code>0</code> for khali, numbers for talis (e.g.{' '}
          <code>X 2 0 3</code>).
        </p>
      </div>
      <div class="field">
        <label class="slider__label" for="theka-tempo">
          Suggested tempo (matras/min)
        </label>
        <input
          id="theka-tempo"
          class="input input--short"
          type="number"
          inputMode="numeric"
          min={TEMPO_MIN}
          max={TEMPO_MAX}
          value={d.value.tempo}
          onInput={(e) => set({ tempo: Number((e.currentTarget as HTMLInputElement).value) })}
        />
      </div>
      <p id="notation-status" class={`note ${error ? 'note--error' : 'note--ok'}`} role="status">
        {error
          ? error
          : parsed
            ? `${parsed.matras.length} matras (${parsed.vibhags.map((v) => v.matras.length).join('+')}).`
            : ''}
      </p>
      <details class="more">
        <summary>Bols SurSangat knows</summary>
        <p class="note">{KNOWN_BOLS.join(', ')}</p>
      </details>
      <div class="actions">
        <button type="submit" class="btn btn--primary" disabled={!parsed || nameMissing}>
          Save theka
        </button>
        <button type="button" class="btn" onClick={() => onDone('')}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function toDraft(t: UserTheka): Draft {
  return { id: t.id, name: t.name, taal: t.taal, notation: t.notation, markers: t.markers.join(' '), tempo: t.defaultTempo };
}

/** The player's own thekas: write, edit, play and delete them. */
export function ThekasScreen() {
  const editing = useSignal<Draft | null>(null);
  const message = useSignal('');
  const sharing = useSignal<string | null>(null);
  const own = library.value.thekas;
  const current = findTheka(settings.value.tabla.thekaId);
  const full = own.length >= MAX_USER_THEKAS;
  return (
    <div class="app">
      <header class="topbar">
        <a class="btn" href="#">
          ← Studio
        </a>
        <h1 class="topbar__title">My thekas</h1>
        <span />
      </header>
      <StorageWarning />
      <main class="settings">
        {editing.value ? (
          <Editor
            key={editing.value.id ?? 'new'}
            draft={editing.value}
            onDone={(m) => {
              editing.value = null;
              message.value = m;
            }}
          />
        ) : (
          <section class="panel" aria-labelledby="own-title">
            <h2 id="own-title" class="panel__title">
              Your thekas
            </h2>
            <p class="note">
              Write a theka in bols and it joins the theka list in the studio, saved on this device
              and included in backups.
            </p>
            <div class="actions">
              <button type="button" class="btn btn--primary" disabled={full} onClick={() => (editing.value = { ...EMPTY })}>
                New theka
              </button>
              {current && current.parsed.tradition !== 'carnatic' && (
                <button
                  type="button"
                  class="btn btn--wrap"
                  disabled={full}
                  onClick={() =>
                    (editing.value = {
                      name: withSuffix(current.name, ' (mine)'),
                      taal: current.taal,
                      notation: current.notation,
                      markers: current.markers.join(' '),
                      tempo: current.defaultTempo,
                    })
                  }
                >
                  <span class="btn__label">Start from {current.name}</span>
                </button>
              )}
            </div>
            {current?.parsed.tradition === 'carnatic' && (
              <p class="note">Your own thekas play on the tabla, so a Carnatic tala can't be used as a starting point yet.</p>
            )}
            {full && <p class="note">You have {MAX_USER_THEKAS} thekas, the most that fit. Delete one to add another.</p>}
            {own.length === 0 ? (
              <p class="note">None yet. {THEKAS.length} built-in thekas are in the studio's list.</p>
            ) : (
              <ul class="presets__list">
                {own.map((t) => (
                  <li key={t.id} class="preset">
                    <div class="preset__main">
                      <div class="preset__text">
                        <span class="preset__name">{t.name}</span>
                        <span class="preset__summary">{t.notation}</span>
                      </div>
                    </div>
                    <div class="preset__actions">
                      <button
                        type="button"
                        class="btn"
                        onClick={() => {
                          updateSettings((s) => ({ ...s, tabla: { ...s.tabla, thekaId: t.id, tempo: t.defaultTempo } }));
                          window.location.hash = '';
                        }}
                      >
                        Use in studio
                      </button>
                      <button type="button" class="btn" onClick={() => (editing.value = toDraft(t))}>
                        Edit
                      </button>
                      <button
                        type="button"
                        class="btn"
                        aria-expanded={sharing.value === t.id}
                        onClick={() => (sharing.value = sharing.value === t.id ? null : t.id)}
                      >
                        Share
                      </button>
                      <button
                        type="button"
                        class="btn btn--danger"
                        onClick={() => {
                          if (window.confirm(`Delete the theka "${t.name}"? Presets that use it will play Teen 1 instead.`)) {
                            deleteUserTheka(t.id);
                            message.value = `Deleted "${t.name}".`;
                          }
                        }}
                      >
                        Delete
                      </button>
                    </div>
                    {sharing.value === t.id && <SharePanel title={t.name} hash={shareTheka(t)} onClose={() => (sharing.value = null)} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <p class="note" role="status">
          {message.value}
        </p>
      </main>
    </div>
  );
}
