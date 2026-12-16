import { InlineRenderer, WorkerRenderer } from '../../audio/render/OfflineRenderer';
import { renderStroke } from './strokes';
import type { StrokeRenderer } from './TablaInstrument';

export function inlineStrokeRenderer(): StrokeRenderer {
  return new InlineRenderer(renderStroke);
}

export function workerStrokeRenderer(): StrokeRenderer {
  return new WorkerRenderer(() => new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' }), renderStroke);
}
