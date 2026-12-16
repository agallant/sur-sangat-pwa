/// <reference lib="webworker" />
import { renderTanpuraString, type StringRenderParams } from './synth';

interface Request {
  id: number;
  params: StringRenderParams[];
}

// Renders string buffers off the main thread, so retuning never stalls the UI or the scheduler.
self.onmessage = (e: MessageEvent<Request>) => {
  const buffers = e.data.params.map((p) => renderTanpuraString(p));
  (self as unknown as Worker).postMessage(
    { id: e.data.id, buffers },
    buffers.map((b) => b.buffer),
  );
};
