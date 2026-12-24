import { describe, expect, it } from 'vitest';
import { ScreenWakeLock, type WakeLockHost } from '../../src/services/wakeLock';

class FakeSentinel {
  released = false;
  private listeners: (() => void)[] = [];
  addEventListener(_type: 'release', l: () => void) {
    this.listeners.push(l);
  }
  release(): Promise<void> {
    if (!this.released) {
      this.released = true;
      for (const l of this.listeners) l();
    }
    return Promise.resolve();
  }
}

function fakeHost(opts: { supported?: boolean; refuse?: boolean } = {}) {
  let visible = true;
  let onVis: () => void = () => {};
  const sentinels: FakeSentinel[] = [];
  let resolvers: ((s: FakeSentinel) => void)[] = [];
  let deferred = false;
  const host: WakeLockHost = {
    wakeLock:
      opts.supported === false
        ? undefined
        : {
            request: () => {
              if (opts.refuse) return Promise.reject(new Error('NotAllowedError'));
              const s = new FakeSentinel();
              sentinels.push(s);
              if (deferred) return new Promise((r) => resolvers.push(() => r(s)));
              return Promise.resolve(s);
            },
          },
    isVisible: () => visible,
    onVisibilityChange: (l) => (onVis = l),
  };
  return {
    host,
    sentinels,
    setVisible(v: boolean) {
      visible = v;
      // The browser releases the lock when the page is hidden.
      if (!v) for (const s of sentinels) void s.release();
      onVis();
    },
    defer() {
      deferred = true;
    },
    resolveAll() {
      for (const r of resolvers) r(new FakeSentinel());
      resolvers = [];
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('ScreenWakeLock', () => {
  it('holds the lock while wanted and releases it after', async () => {
    const f = fakeHost();
    const w = new ScreenWakeLock(f.host);
    expect(w.status).toBe('off');
    w.setWanted(true);
    await flush();
    expect(w.status).toBe('active');
    expect(f.sentinels).toHaveLength(1);
    w.setWanted(false);
    await flush();
    expect(w.status).toBe('off');
    expect(f.sentinels[0]!.released).toBe(true);
  });

  it('asks again when the page comes back while still playing', async () => {
    const f = fakeHost();
    const w = new ScreenWakeLock(f.host);
    w.setWanted(true);
    await flush();
    f.setVisible(false);
    await flush();
    expect(w.status).toBe('off');
    f.setVisible(true);
    await flush();
    expect(w.status).toBe('active');
    expect(f.sentinels).toHaveLength(2);
  });

  it('does not ask again once playback has stopped', async () => {
    const f = fakeHost();
    const w = new ScreenWakeLock(f.host);
    w.setWanted(true);
    await flush();
    w.setWanted(false);
    f.setVisible(false);
    f.setVisible(true);
    await flush();
    expect(f.sentinels).toHaveLength(1);
    expect(w.status).toBe('off');
  });

  it('lets go of a lock granted after playback stopped', async () => {
    const f = fakeHost();
    f.defer();
    const w = new ScreenWakeLock(f.host);
    w.setWanted(true);
    w.setWanted(false);
    f.resolveAll();
    await flush();
    expect(w.status).toBe('off');
    expect(f.sentinels[0]!.released).toBe(true);
  });

  it('does not report a refusal that arrives after playback stopped', async () => {
    let reject: (e: Error) => void = () => {};
    const host: WakeLockHost = {
      wakeLock: { request: () => new Promise((_, r) => (reject = r)) },
      isVisible: () => true,
      onVisibilityChange: () => {},
    };
    const w = new ScreenWakeLock(host);
    w.setWanted(true);
    w.setWanted(false);
    reject(new Error('NotAllowedError'));
    await flush();
    expect(w.status).toBe('off');
  });

  it('reports a refusal', async () => {
    const w = new ScreenWakeLock(fakeHost({ refuse: true }).host);
    w.setWanted(true);
    await flush();
    expect(w.status).toBe('refused');
  });

  it('reports a browser without the API and never throws', async () => {
    const w = new ScreenWakeLock(fakeHost({ supported: false }).host);
    expect(w.supported).toBe(false);
    w.setWanted(true);
    await flush();
    w.setWanted(false);
    expect(w.status).toBe('unsupported');
  });

  it('tells subscribers about changes', async () => {
    const seen: string[] = [];
    const w = new ScreenWakeLock(fakeHost().host);
    w.subscribe((s) => seen.push(s));
    w.setWanted(true);
    await flush();
    w.setWanted(false);
    await flush();
    expect(seen).toEqual(['off', 'active', 'off']);
  });
});
