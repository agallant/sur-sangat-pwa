import { signal } from '@preact/signals';

/** A new version is installed and waiting; the player can apply it with applyUpdate(). */
export const updateReady = signal(false);
/** The app has been cached and will open with no network from now on. */
export const offlineReady = signal(false);

let waitingWorker: ServiceWorker | null = null;
let reloadOnTakeover = false;

function activate(worker: ServiceWorker): void {
  reloadOnTakeover = true;
  worker.postMessage({ type: 'SKIP_WAITING' });
}

/** Reloads into the waiting version. */
export function applyUpdate(): void {
  if (waitingWorker) activate(waitingWorker);
}

/**
 * Registers the service worker (production builds only). `isBusy` says whether audio is playing:
 * a waiting update found at launch is applied straight away unless the player already started
 * something; one found later waits for the player to tap "Update", so a practice session is never
 * reloaded from under them.
 */
export function registerServiceWorker(isBusy: () => boolean): void {
  if (import.meta.env.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  const sw = navigator.serviceWorker;
  const hadController = sw.controller !== null;

  sw.addEventListener('controllerchange', () => {
    // The first install also fires this (clients.claim); only reload for an update we asked for.
    if (reloadOnTakeover && hadController) window.location.reload();
  });

  const track = (worker: ServiceWorker) => {
    const onState = () => {
      if (worker.state !== 'installed') return;
      if (sw.controller) {
        waitingWorker = worker;
        updateReady.value = true;
      } else {
        offlineReady.value = true;
      }
    };
    worker.addEventListener('statechange', onState);
    onState();
  };

  window.addEventListener('load', () => {
    sw.register(`${base}sw.js`, { scope: base })
      .then((reg) => {
        if (reg.active) offlineReady.value = true;
        if (reg.waiting && sw.controller) {
          waitingWorker = reg.waiting;
          if (!isBusy()) activate(reg.waiting);
          else updateReady.value = true;
        }
        if (reg.installing) track(reg.installing);
        reg.addEventListener('updatefound', () => {
          if (reg.installing) track(reg.installing);
        });
        // Long practice sessions: look for a new version every hour and when the app returns.
        setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
        });
      })
      .catch((err: unknown) => console.warn('Service worker registration failed', err));
  });
}
