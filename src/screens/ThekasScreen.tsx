import { useSignal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { Segmented } from '../components/Segmented';
import { Switch } from '../components/Switch';
import { StorageWarning } from '../components/StorageWarning';
import { THEKAS } from '../music/tabla/catalog';
import { KNOWN_BOLS } from '../music/tabla/bols';
import { ENDING_EVERY_CHOICES, NotationError, parseTheka, type ParsedTheka } from '../music/tabla/notation';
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
  /** Ending variation: on or off, its bols, and every how many cycles it plays. */
  endingOn: boolean;
  ending: string;
  every: number;
}

const EMPTY: Draft = {
  name: '',
  taal: '',
  notation: 'Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha',
  markers: 'X 2 0 3',
  tempo: 100,
  endingOn: false,
  ending: 'Dha TiRaKiTa Dhin Dha',
  every: 4,
};

/** Bols offered as buttons, so a theka can be written on a phone without fiddly typing. */
const PALETTE = ['Dha', 'Dhin', 'Dhi', 'Ta', 'Tin', 'Na', 'Ti', 'Tu', 'Ge', 'Ke', 'Kat', 'TiRaKiTa', 'S'];

function endingOf(d: Draft): UserTheka['ending'] {
  return d.endingOn ? { notation: d.ending, every: d.every } : undefined;
}

/**
 * Inserts `text` at the caret of a text field (replacing any selection), as one word: spaces are
 * added around it unless it joins a word (an accent mark, or a bol added to a matra with "+").
 */
function insertAt(el: HTMLTextAreaElement | null, value: string, text: string, join: boolean): { value: string; caret: number } {
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  // A bol joined to the matra before the caret joins it across any spaces typed after it (not a
  // line break, which the player put there to separate matras).
  const before = join ? value.slice(0, start).replace(/[ \t]+$/, '') : value.slice(0, start);
  const after = value.slice(end);
  const pad = join || before === '' || /\s$/.test(before) ? '' : ' ';
  const tail = join || after === '' || /^\s/.test(after) ? '' : ' ';
  const inserted = pad + text + tail;
  return { value: before + inserted + after, caret: before.length + pad.length + text.length };
}

/** The same check saving and reloading use (userThekaProblem), plus the cycle for the summary. */
function check(d: Draft): { parsed: ParsedTheka | null; error: string | null } {
  const markers = d.markers.trim().split(/\s+/);
  const error = userThekaProblem(d.notation, markers, endingOf(d));
  return error ? { parsed: null, error } : { parsed: parseTheka(normalizeNotation(d.notation), markers), error: null };
}

function Editor({ draft, onDone }: { draft: Draft; onDone: (message: string) => void }) {
  const d = useSignal<Draft>(draft);
  const set = (patch: Partial<Draft>) => (d.value = { ...d.value, ...patch });
  const { parsed, error } = check(d.value);
  const nameMissing = d.value.name.trim() === '';
  const notationRef = useRef<HTMLTextAreaElement>(null);
  const joinNext = useSignal(false);
  const insert = (text: string, join = joinNext.value) => {
    const el = notationRef.current;
    const r = insertAt(el, d.value.notation, text, join);
    // Update the field and its caret now, not on a later frame: by then the player (or a quick
    // second tap) may have moved to another field, and focus would be pulled back from it. Preact
    // then finds the field already holds the new value and leaves the caret where it is.
    if (el) {
      el.value = r.value;
      el.focus();
      el.setSelectionRange(r.caret, r.caret);
    }
    set({ notation: r.value });
    joinNext.value = false;
  };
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
            ending: endingOf(d.value),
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
          ref={notationRef}
          value={d.value.notation}
          onInput={(e) => set({ notation: (e.currentTarget as HTMLTextAreaElement).value })}
        />
        <div class="palette" role="group" aria-label="Insert bols">
          {PALETTE.map((b) => (
            <button key={b} type="button" class="btn btn--small palette__bol" onClick={() => insert(b)}>
              {b}
            </button>
          ))}
          <button type="button" class="btn btn--small" aria-pressed={joinNext.value} onClick={() => (joinNext.value = !joinNext.value)}>
            + same matra
          </button>
          <button type="button" class="btn btn--small" onClick={() => insert('^', true)}>
            Accent ^
          </button>
          <button type="button" class="btn btn--small" onClick={() => insert('_', true)}>
            Soft _
          </button>
          <button type="button" class="btn btn--small" onClick={() => insert('|')}>
            Vibhag |
          </button>
        </div>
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
      <div class="field">
        <Switch
          label="Ending variation"
          checked={d.value.endingOn}
          onChange={(endingOn) => set({ endingOn })}
        />
        {d.value.endingOn && (
          <>
            <label class="slider__label" for="theka-ending">
              Ending bols
            </label>
            <input
              id="theka-ending"
              class="input"
              spellcheck={false}
              autocapitalize="off"
              value={d.value.ending}
              aria-describedby="ending-help notation-status"
              onInput={(e) => set({ ending: (e.currentTarget as HTMLInputElement).value })}
            />
            <Segmented
              label="Play it every"
              value={String(d.value.every)}
              options={ENDING_EVERY_CHOICES.map((n) => ({ value: String(n), label: n === 1 ? 'cycle' : `${n} cycles` }))}
              onChange={(v) => set({ every: Number(v) })}
            />
            <p id="ending-help" class="note">
              These matras replace the last ones of the cycle {d.value.every === 1 ? 'on every cycle' : `once every ${d.value.every} cycles`}, leading into
              sam, the way a player varies the approach to sam.
            </p>
          </>
        )}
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
  return {
    id: t.id,
    name: t.name,
    taal: t.taal,
    notation: t.notation,
    markers: t.markers.join(' '),
    tempo: t.defaultTempo,
    endingOn: t.ending !== undefined,
    ending: t.ending?.notation ?? EMPTY.ending,
    every: t.ending?.every ?? EMPTY.every,
  };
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
                      endingOn: current.ending !== undefined,
                      ending: current.ending?.notation ?? EMPTY.ending,
                      every: current.ending?.every ?? EMPTY.every,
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
