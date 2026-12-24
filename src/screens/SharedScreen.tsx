import { useSignal } from '@preact/signals';
import { useMemo } from 'preact/hooks';
import { StorageWarning } from '../components/StorageWarning';
import { STYLE_LABEL } from '../music/tanpura/pattern';
import { noteLabel } from '../music/tuning/pitch';
import { isRejected, toTheka } from '../state/library';
import { readShare } from '../state/share';
import { findTheka, importSharedPreset, importSharedTheka, recallPreset, sameUserTheka, updateSettings } from '../state/store';

/**
 * Opened from a shared link: shows what the link holds and asks before adding anything. Nothing
 * is applied or saved until the player says so.
 */
export function SharedScreen({ hash }: { hash: string }) {
  const shared = useMemo(() => readShare(hash), [hash]);
  const result = useSignal<{ ok: boolean; text: string; id?: string } | null>(null);

  let body;
  if (isRejected(shared)) {
    body = (
      <section class="panel" aria-labelledby="shared-title">
        <h2 id="shared-title" class="panel__title">
          This link can’t be used
        </h2>
        <p class="note note--error">
          {shared.what} can’t be opened: {shared.reason}.
        </p>
      </section>
    );
  } else {
    const theka = shared.theka ? toTheka(shared.theka) : null;
    const already = shared.theka ? sameUserTheka(shared.theka) : undefined;
    const title = shared.kind === 'theka' ? shared.theka.name : shared.preset.name;
    body = (
      <section class="panel" aria-labelledby="shared-title">
        <h2 id="shared-title" class="panel__title">
          {shared.kind === 'theka' ? 'A shared theka' : 'A shared preset'}: {title}
        </h2>
        {shared.kind === 'preset' && (
          <p class="theka-info">
            {(() => {
              const { pitch, tabla, tanpura } = shared.preset.session;
              const plays = theka?.name ?? findTheka(tabla.thekaId)?.name ?? 'Teen 1';
              return `Sa ${noteLabel(pitch.tonic)} · ${plays} at ${tabla.tempo} · ${STYLE_LABEL[tanpura.style]} tanpura`;
            })()}
          </p>
        )}
        {theka && (
          <>
            <p class="theka-info">
              <span>
                {theka.taal} · {theka.parsed.matras.length} matras ({theka.parsed.vibhags.map((v) => v.matras.length).join('+')})
              </span>
              <span class="tag tag--own">{shared.kind === 'preset' ? 'Comes with its theka' : 'Theka'}</span>
            </p>
            <p class="share__notation">{shared.theka!.notation}</p>
            {shared.theka!.ending && (
              <p class="share__notation">
                Ending, every {shared.theka!.ending.every === 1 ? 'cycle' : `${shared.theka!.ending.every} cycles`}: {shared.theka!.ending.notation}
              </p>
            )}
            {already && <p class="note">You already have this theka, as “{already.name}”. It won’t be added twice.</p>}
          </>
        )}
        <p class="note">Shared thekas and presets are saved on this device, with your own, and included in backups.</p>
        {result.value === null ? (
          <div class="actions">
            <button
              type="button"
              class="btn btn--primary"
              onClick={() => {
                const r = shared.kind === 'theka' ? importSharedTheka(shared.theka) : importSharedPreset(shared.preset, shared.theka);
                if (!r.ok) result.value = { ok: false, text: r.reason };
                else if (shared.kind === 'theka') result.value = { ok: true, id: r.id, text: r.existing ? 'It was already in your thekas.' : `Added “${title}” to your thekas.` };
                else result.value = { ok: true, id: r.id, text: `Added the preset “${title}”.` };
              }}
            >
              {shared.kind === 'theka' ? (already ? 'Use it' : 'Add to my thekas') : 'Add preset'}
            </button>
            <a class="btn" href="#">
              Not now
            </a>
          </div>
        ) : (
          <>
            <p class={result.value.ok ? 'note' : 'note note--error'} role="status">
              {result.value.text}
            </p>
            {result.value.ok && (
              <div class="actions">
                <button
                  type="button"
                  class="btn btn--primary"
                  onClick={() => {
                    const id = result.value!.id!;
                    if (shared.kind === 'theka') updateSettings((s) => ({ ...s, tabla: { ...s.tabla, thekaId: id, tempo: shared.theka.defaultTempo } }));
                    else recallPreset(id);
                    window.location.hash = '';
                  }}
                >
                  {shared.kind === 'theka' ? 'Play it in the studio' : 'Recall it now'}
                </button>
                <a class="btn" href={shared.kind === 'theka' ? '#thekas' : '#'}>
                  {shared.kind === 'theka' ? 'My thekas' : 'Studio'}
                </a>
              </div>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <div class="app">
      <header class="topbar">
        <a class="btn" href="#">
          ← Studio
        </a>
        <h1 class="topbar__title">Shared with you</h1>
        <span />
      </header>
      <StorageWarning />
      <main class="settings">{body}</main>
    </div>
  );
}
