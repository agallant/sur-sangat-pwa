import { tanpuraStringSteps, type StringRenderParams } from './synth';

/** Turns render parameters into sample data. Swappable: worker, main thread, or recordings. */
export interface StringRenderer {
  render(params: StringRenderParams[]): Promise<Float32Array[]>;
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

/**
 * Renders on the calling thread. Used in tests and as a fallback when workers fail. Synthesis is
 * time-sliced (see `tanpuraStringSteps`), so no task blocks input or painting for more than about
 * `INLINE_SLICE_MS` plus one step.
 */
export class InlineRenderer implements StringRenderer {
  async render(params: StringRenderParams[]): Promise<Float32Array[]> {
    const out: Float32Array[] = [];
    for (const p of params) out.push(await runSliced(tanpuraStringSteps(p)));
    return out;
  }
  dispose(): void {}
}

/** Renders in a dedicated worker; falls back to the main thread if the worker can't start. */
export class WorkerRenderer implements StringRenderer {
  private worker: Worker | null = null;
  private broken = false;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (b: Float32Array[]) => void; reject: (e: unknown) => void }>();
  private readonly inline = new InlineRenderer();

  private ensureWorker(): Worker | null {
    if (this.broken) return null;
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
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

  async render(params: StringRenderParams[]): Promise<Float32Array[]> {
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
