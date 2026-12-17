/// <reference lib="webworker" />
import { serveRenderer } from '../../audio/render/OfflineRenderer';
import { renderTanpuraString } from './synth';

// Renders string buffers off the main thread, so retuning never stalls the UI or the scheduler.
serveRenderer(self, renderTanpuraString);
