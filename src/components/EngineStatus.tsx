import type { EngineStatus } from '../audio/types';

const TEXT: Record<EngineStatus, string> = {
  idle: 'Audio off',
  starting: 'Starting…',
  running: 'Audio ready',
  suspended: 'Paused by browser',
  interrupted: 'Interrupted',
  closed: 'Audio closed',
  unsupported: 'No Web Audio',
  error: 'Audio error',
};

export function engineStatusText(status: EngineStatus): string {
  return TEXT[status];
}

/** Compact status pill for the audio engine. */
export function EngineStatusBadge({ status }: { status: EngineStatus }) {
  return (
    <span class={`badge badge--${status}`} role="status">
      <span class="badge__dot" aria-hidden="true" />
      {TEXT[status]}
    </span>
  );
}
