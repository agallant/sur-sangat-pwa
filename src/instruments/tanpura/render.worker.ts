/// <reference lib="webworker" />
import { renderTanpuraString, type StringRenderParams } from './synth';

interface Request {
  id: number;
  params: StringRenderParams[];
}

// Renders string buffers off the main thread, so retuning never stalls the UI or the scheduler.
self.onmessage = (e: MessageEvent<Request>) => {
  // Only the page that created this dedicated worker can message it (origin ""); refuse
  // anything else outright.
  if (e.origin !== '' && e.origin !== self.location.origin) return;
  const buffers = e.data.params.map((p) => renderTanpuraString(p));
  (self as unknown as Worker).postMessage(
    { id: e.data.id, buffers },
    buffers.map((b) => b.buffer),
  );
};
