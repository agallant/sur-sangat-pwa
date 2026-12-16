/// <reference lib="webworker" />
// Sends a message every `intervalMs`. Timers in dedicated workers aren't throttled the way
// background-tab timers on the main thread are, so the scheduler keeps waking up on time.
let id: ReturnType<typeof setInterval> | undefined;

self.onmessage = (e: MessageEvent<{ intervalMs: number }>) => {
  if (id !== undefined) clearInterval(id);
  id = setInterval(() => self.postMessage('tick'), e.data.intervalMs);
};
