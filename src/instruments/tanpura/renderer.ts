import { InlineRenderer, WorkerRenderer, type OfflineRenderer } from '../../audio/render/OfflineRenderer';
import { renderTanpuraString, tanpuraStringSteps, type StringRenderParams } from './synth';

/** Turns string parameters into sample data. Swappable: worker, main thread, or recordings. */
export type StringRenderer = OfflineRenderer<StringRenderParams>;

export function inlineStringRenderer(): StringRenderer {
  return new InlineRenderer(renderTanpuraString, tanpuraStringSteps);
}

export function workerStringRenderer(): StringRenderer {
  return new WorkerRenderer(() => new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' }), renderTanpuraString, tanpuraStringSteps);
}
