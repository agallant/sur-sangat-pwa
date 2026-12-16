/// <reference lib="webworker" />
import { serveRenderer } from '../../audio/render/OfflineRenderer';
import { renderStroke } from './strokes';

// Renders stroke buffers off the main thread, so retuning never stalls the UI or the scheduler.
serveRenderer(self, renderStroke);
