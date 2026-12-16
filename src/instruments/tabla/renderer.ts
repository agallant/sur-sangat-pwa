import { InlineRenderer, WorkerRenderer } from '../../audio/render/OfflineRenderer';
import { renderStroke, strokeSteps } from './strokes';
import type { StrokeRenderer } from './TablaInstrument';

export function inlineStrokeRenderer(): StrokeRenderer {
  return new InlineRenderer(renderStroke, strokeSteps);
}

export function workerStrokeRenderer(): StrokeRenderer {
  return new WorkerRenderer(() => new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' }), renderStroke, strokeSteps);
}
