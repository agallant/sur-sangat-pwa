/// <reference lib="webworker" />
// Sends a message every `intervalMs`. Timers in dedicated workers aren't throttled the way
// background-tab timers on the main thread are, so the scheduler keeps waking up on time.
let id: ReturnType<typeof setInterval> | undefined;

self.onmessage = (e: MessageEvent<{ intervalMs: number }>) => {
  // Only the page that created this dedicated worker can message it (origin ""); refuse
  // anything else outright.
  if (e.origin !== '' && e.origin !== self.location.origin) return;
  if (id !== undefined) clearInterval(id);
  id = setInterval(() => self.postMessage('tick'), e.data.intervalMs);
};
