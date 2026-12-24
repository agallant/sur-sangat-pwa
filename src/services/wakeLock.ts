/**
 * Keeps the screen on with the Screen Wake Lock API, so a phone on a music stand doesn't dim and
 * lock in the middle of practice.
 *
 * The browser releases a wake lock whenever the page is hidden (another app, the screen locked by
 * hand), so it is requested again each time the page comes back while it is still wanted.
 * Browsers without the API (Safari before 16.4, Firefox before 126) report "unsupported"; the app
 * says so rather than pretending.
 */

export type WakeLockStatus = 'off' | 'active' | 'unsupported' | 'refused';

interface Sentinel {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
}

export interface WakeLockHost {
  /** `navigator.wakeLock`, when the browser has it. */
  wakeLock?: { request(type: 'screen'): Promise<Sentinel> };
  isVisible(): boolean;
  onVisibilityChange(listener: () => void): void;
}

export function browserWakeLockHost(): WakeLockHost {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { wakeLock?: WakeLockHost['wakeLock'] });
  return {
    wakeLock: nav?.wakeLock,
    isVisible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
    onVisibilityChange: (l) => {
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', l);
    },
  };
}

export class ScreenWakeLock {
  private wanted = false;
  private sentinel: Sentinel | null = null;
  private requesting: Promise<void> | null = null;
  private current: WakeLockStatus;
  private readonly listeners = new Set<(s: WakeLockStatus) => void>();

  constructor(private readonly host: WakeLockHost = browserWakeLockHost()) {
    this.current = host.wakeLock ? 'off' : 'unsupported';
    host.onVisibilityChange(() => {
      if (this.wanted && host.isVisible()) void this.acquire();
    });
  }

  get status(): WakeLockStatus {
    return this.current;
  }

  get supported(): boolean {
    return this.host.wakeLock !== undefined;
  }

  subscribe(listener: (s: WakeLockStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => this.listeners.delete(listener);
  }

  /** Asks for the screen to stay on (true) or lets it sleep again (false). */
  setWanted(wanted: boolean): void {
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    if (wanted) void this.acquire();
    else void this.release();
  }

  private set(status: WakeLockStatus): void {
    if (status === this.current) return;
    this.current = status;
    for (const l of this.listeners) l(status);
  }

  private acquire(): Promise<void> {
    const api = this.host.wakeLock;
    if (!api || this.sentinel || !this.host.isVisible()) return Promise.resolve();
    if (this.requesting) return this.requesting;
    this.requesting = (async () => {
      try {
        const sentinel = await api.request('screen');
        if (!this.wanted) {
          // Playback stopped while the request was pending.
          await sentinel.release();
          return;
        }
        this.sentinel = sentinel;
        sentinel.addEventListener('release', () => {
          if (this.sentinel === sentinel) this.sentinel = null;
          // Released by the browser (page hidden): it is requested again when the page is shown.
          if (this.current === 'active') this.set('off');
        });
        this.set('active');
      } catch {
        // Refused: low battery mode, a permissions policy, or a page that isn't visible yet.
        // Not worth reporting if playback stopped while the request was pending.
        if (this.wanted) this.set('refused');
      } finally {
        this.requesting = null;
      }
    })();
    return this.requesting;
  }

  private async release(): Promise<void> {
    const s = this.sentinel;
    this.sentinel = null;
    if (this.current !== 'unsupported') this.set('off');
    if (s && !s.released) {
      try {
        await s.release();
      } catch {
        // Already released.
      }
    }
  }
}
