/** Smallest audible step of the volume scale, in dB, at volume 1 (of 100). */
export const VOLUME_FLOOR_DB = -50;

/** Time constant for gain changes: short enough to feel instant, long enough not to click. */
export const GAIN_SMOOTHING_S = 0.015;

/**
 * Maps a 0–100 volume control to linear gain on a decibel scale, so equal steps of the control
 * sound like equal steps of loudness. 0 is silence, 100 is unity gain.
 */
export function volumeToGain(volume: number): number {
  if (!Number.isFinite(volume) || volume <= 0) return 0;
  const v = Math.min(volume, 100);
  const db = ((100 - v) / 99) * VOLUME_FLOOR_DB;
  return 10 ** (db / 20);
}

/** Converts decibels to linear gain. */
export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

/**
 * Moves an AudioParam smoothly to `value`, starting now, without the click an abrupt `.value`
 * assignment makes. Safe to call repeatedly while a previous change is still settling.
 */
export function smoothSet(param: AudioParam, value: number, now: number, timeConstant = GAIN_SMOOTHING_S): void {
  param.cancelScheduledValues(now);
  // Pin the current value first: otherwise the ramp would start from the last scheduled value.
  param.setValueAtTime(param.value, now);
  param.setTargetAtTime(value, now, timeConstant);
}
