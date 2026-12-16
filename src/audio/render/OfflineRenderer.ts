/**
 * Renders synthesized sounds into sample buffers, off the main thread where possible so neither
 * the UI nor the scheduler stalls. Each instrument supplies its pure render function (used inline)
 * and a factory for a worker that runs the same function (see `serveRenderer`).
 */

export interface OfflineRenderer<P> {
  render(params: P[]): Promise<Float32Array[]>;
  dispose(): void;
}

/** Lets the browser handle input and paint between pieces of main-thread work. */
export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Longest stretch of main-thread synthesis between yields, in ms. */
export const INLINE_SLICE_MS = 8;

const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Runs a stepped render, yielding to the page whenever a slice of about `sliceMs` is used up. */
export async function runSliced<T>(steps: Generator<void, T>, sliceMs = INLINE_SLICE_MS): Promise<T> {
  let start = clock();
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (clock() - start >= sliceMs) {
      await yieldToMain();
      start = clock();
    }
  }
}

/** A render that can pause between pieces (see `runSliced`); it must give the same samples. */
export type SteppedRender<P> = (params: P) => Generator<void, Float32Array>;

/**
 * Renders on the calling thread. Used in tests and as a fallback when workers fail. Yields to the
 * page before each item, and with a stepped render, every ~`INLINE_SLICE_MS` within an item, so a
 * long sound never blocks input or painting for the whole render.
 */
export class InlineRenderer<P> implements OfflineRenderer<P> {
  constructor(
    private readonly fn: (params: P) => Float32Array,
    private readonly steps?: SteppedRender<P>,
  ) {}
  async render(params: P[]): Promise<Float32Array[]> {
    const out: Float32Array[] = [];
    for (const p of params) {
      if (this.steps) {
        out.push(await runSliced(this.steps(p)));
      } else {
        await yieldToMain();
        out.push(this.fn(p));
      }
    }
    return out;
  }
  dispose(): void {}
}

interface Pending {
  resolve: (b: Float32Array[]) => void;
  reject: (e: unknown) => void;
}

/** Renders in a dedicated worker; falls back to the main thread if the worker can't start. */
export class WorkerRenderer<P> implements OfflineRenderer<P> {
  private worker: Worker | null = null;
  private broken = false;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly inline: InlineRenderer<P>;

  /**
   * `createWorker` must call `new Worker(new URL('./x.worker.ts', import.meta.url), ...)` in the
   * instrument's own module, so the bundler finds and builds the worker.
   */
  constructor(
    private readonly createWorker: () => Worker,
    fn: (params: P) => Float32Array,
    steps?: SteppedRender<P>,
  ) {
    this.inline = new InlineRenderer(fn, steps);
  }

  private ensureWorker(): Worker | null {
    if (this.broken) return null;
    if (this.worker) return this.worker;
    try {
      const w = this.createWorker();
      w.onmessage = (e: MessageEvent<{ id: number; buffers: Float32Array[] }>) => {
        const p = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        p?.resolve(e.data.buffers);
      };
      w.onerror = (e) => {
        this.broken = true;
        w.terminate();
        this.worker = null;
        for (const p of this.pending.values()) p.reject(e);
        this.pending.clear();
      };
      this.worker = w;
      return w;
    } catch {
      this.broken = true;
      return null;
    }
  }

  async render(params: P[]): Promise<Float32Array[]> {
    const w = this.ensureWorker();
    if (!w) return this.inline.render(params);
    const id = this.nextId++;
    try {
      return await new Promise<Float32Array[]>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        w.postMessage({ id, params });
      });
    } catch {
      return this.inline.render(params);
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

/** The worker side: answers render requests with transferable sample buffers. */
export function serveRenderer<P>(scope: { onmessage: unknown; postMessage: unknown }, fn: (params: P) => Float32Array): void {
  const s = scope as unknown as Worker;
  const ownOrigin = (scope as unknown as { location?: { origin?: string } }).location?.origin;
  s.onmessage = (e: MessageEvent<{ id: number; params: P[] }>) => {
    // Only the page that created this dedicated worker can message it (origin ""); refuse
    // anything else outright.
    if (e.origin !== '' && e.origin !== ownOrigin) return;
    const buffers = e.data.params.map(fn);
    s.postMessage({ id: e.data.id, buffers }, buffers.map((b) => b.buffer));
  };
}
