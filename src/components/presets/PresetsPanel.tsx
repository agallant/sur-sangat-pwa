import { useSignal } from '@preact/signals';
import { STYLE_LABEL } from '../../music/tanpura/pattern';
import { noteLabel } from '../../music/tuning/pitch';
import { MAX_NAME_LENGTH, MAX_PRESETS, type Preset } from '../../state/library';
import {
  deletePreset,
  duplicatePreset,
  findTheka,
  library,
  overwritePreset,
  recallPreset,
  renamePreset,
  savePreset,
} from '../../state/store';
import { sharePreset } from '../../state/share';
import { SharePanel } from '../share/SharePanel';

function summary(p: Preset): string {
  const { pitch, tabla, tanpura } = p.session;
  const theka = findTheka(tabla.thekaId);
  return `Sa ${noteLabel(pitch.tonic)} · ${theka?.name ?? 'Teen 1'} at ${tabla.tempo} · ${STYLE_LABEL[tanpura.style]} tanpura`;
}

function PresetRow({ preset, onMessage }: { preset: Preset; onMessage: (m: string) => void }) {
  const renaming = useSignal(false);
  const name = useSignal(preset.name);
  const nameError = useSignal('');
  const sharing = useSignal(false);
  const full = library.value.presets.length >= MAX_PRESETS;
  // A preset that plays one of your own thekas brings it along in the link.
  const ownTheka = library.value.thekas.find((t) => t.id === preset.session.tabla.thekaId) ?? null;
  return (
    <li class="preset">
      <div class="preset__main">
        <div class="preset__text">
          <span class="preset__name">{preset.name}</span>
          <span class="preset__summary">{summary(preset)}</span>
        </div>
        <button
          type="button"
          class="btn btn--primary"
          aria-label={`Recall ${preset.name}`}
          onClick={() => {
            if (recallPreset(preset.id)) onMessage(`Recalled "${preset.name}".`);
          }}
        >
          Recall
        </button>
      </div>
      <details class="preset__more">
        <summary>
          Edit<span class="visually-hidden"> {preset.name}</span>
        </summary>
        <div class="preset__actions">
          {renaming.value ? (
            <form
              class="preset__rename"
              onSubmit={(e) => {
                e.preventDefault();
                if (!renamePreset(preset.id, name.value)) {
                  nameError.value = 'Give the preset a name.';
                  return;
                }
                nameError.value = '';
                renaming.value = false;
                onMessage('Preset renamed.');
              }}
            >
              <label class="visually-hidden" for={`rename-${preset.id}`}>
                New name for {preset.name}
              </label>
              <input
                id={`rename-${preset.id}`}
                class="input"
                value={name.value}
                maxLength={MAX_NAME_LENGTH}
                aria-invalid={nameError.value ? 'true' : undefined}
                aria-describedby={nameError.value ? `rename-error-${preset.id}` : undefined}
                onInput={(e) => {
                  name.value = (e.currentTarget as HTMLInputElement).value;
                  nameError.value = '';
                }}
              />
              <button type="submit" class="btn">
                Save name
              </button>
              <button
                type="button"
                class="btn"
                onClick={() => {
                  renaming.value = false;
                  nameError.value = '';
                }}
              >
                Cancel
              </button>
              {nameError.value && (
                <p id={`rename-error-${preset.id}`} class="note note--error" role="alert">
                  {nameError.value}
                </p>
              )}
            </form>
          ) : (
            <button
              type="button"
              class="btn"
              onClick={() => {
                name.value = preset.name;
                renaming.value = true;
              }}
            >
              Rename
            </button>
          )}
          <button
            type="button"
            class="btn"
            onClick={() => {
              overwritePreset(preset.id);
              onMessage(`"${preset.name}" now holds the current settings.`);
            }}
          >
            Save current here
          </button>
          <button
            type="button"
            class="btn"
            disabled={full}
            onClick={() => {
              if (duplicatePreset(preset.id)) onMessage(`Duplicated "${preset.name}".`);
            }}
          >
            Duplicate
          </button>
          <button type="button" class="btn" aria-expanded={sharing.value} onClick={() => (sharing.value = !sharing.value)}>
            Share
          </button>
          <button
            type="button"
            class="btn btn--danger"
            onClick={() => {
              if (window.confirm(`Delete the preset "${preset.name}"?`)) {
                deletePreset(preset.id);
                onMessage(`Deleted "${preset.name}".`);
              }
            }}
          >
            Delete
          </button>
        </div>
      </details>
      {sharing.value && <SharePanel title={preset.name} hash={sharePreset(preset, ownTheka)} onClose={() => (sharing.value = false)} />}
    </li>
  );
}

/**
 * Named snapshots of the whole session (pitch, tanpura, tabla, mix). The current session also
 * saves itself automatically, so presets are for coming back to a setup, not for not losing one.
 */
export function PresetsPanel() {
  const name = useSignal('');
  const message = useSignal('');
  const presets = library.value.presets;
  const full = presets.length >= MAX_PRESETS;
  return (
    <section class="panel presets" aria-labelledby="presets-title">
      <div class="panel__head">
        <h2 id="presets-title" class="panel__title">
          Presets
        </h2>
        <span class="badge">
          {presets.length} of {MAX_PRESETS}
        </span>
      </div>
      <p class="note">Your current setup saves itself. Presets keep named setups to come back to.</p>
      <form
        class="presets__save"
        onSubmit={(e) => {
          e.preventDefault();
          const p = savePreset(name.value);
          if (p) {
            message.value = `Saved "${p.name}".`;
            name.value = '';
          }
        }}
      >
        <label class="visually-hidden" for="preset-name">
          Name for the new preset
        </label>
        <input
          id="preset-name"
          class="input"
          placeholder="Name, e.g. Yaman practice"
          value={name.value}
          maxLength={MAX_NAME_LENGTH}
          onInput={(e) => (name.value = (e.currentTarget as HTMLInputElement).value)}
        />
        <button type="submit" class="btn" disabled={full}>
          Save current as preset
        </button>
      </form>
      {full && <p class="note">The list is full. Delete a preset to make room.</p>}
      <p class="note" role="status">
        {message.value}
      </p>
      {presets.length === 0 ? (
        <p class="note">No presets yet.</p>
      ) : (
        <ol class="presets__list">
          {presets.map((p) => (
            <PresetRow key={p.id} preset={p} onMessage={(m) => (message.value = m)} />
          ))}
        </ol>
      )}
    </section>
  );
}
