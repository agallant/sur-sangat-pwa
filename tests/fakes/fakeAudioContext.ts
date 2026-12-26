/**
 * A minimal in-memory stand-in for the Web Audio API, enough to test the engine's lifecycle,
 * routing and scheduling in Node with no audio hardware. It records what was scheduled instead of
 * making sound. Time only moves when a test calls `advance()`.
 */

export class FakeAudioParam {
  value: number;
  readonly events: { type: string; value: number; time: number; extra?: number }[] = [];
  constructor(value = 0) {
    this.value = value;
  }
  setValueAtTime(value: number, time: number) {
    this.events.push({ type: 'set', value, time });
    this.value = value;
    return this;
  }
  setTargetAtTime(value: number, time: number, timeConstant: number) {
    this.events.push({ type: 'target', value, time, extra: timeConstant });
    // Tests read `.value` as the settled value.
    this.value = value;
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ type: 'linear', value, time });
    this.value = value;
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    this.events.push({ type: 'exp', value, time });
    this.value = value;
    return this;
  }
  cancelScheduledValues(time: number) {
    this.events.push({ type: 'cancel', value: this.value, time });
    return this;
  }
  cancelAndHoldAtTime(time: number) {
    this.events.push({ type: 'hold', value: this.value, time });
    return this;
  }
  setValueCurveAtTime(values: Float32Array, time: number, duration: number) {
    this.events.push({ type: 'curve', value: values[values.length - 1] ?? 0, time, extra: duration });
    return this;
  }
}

export class FakeNode {
  readonly connections: unknown[] = [];
  constructor(readonly context: FakeAudioContext) {}
  connect(dest: unknown) {
    this.connections.push(dest);
    return dest;
  }
  disconnect() {
    this.connections.length = 0;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeAudioParam(1);
}

export class FakeCompressor extends FakeNode {
  readonly threshold = new FakeAudioParam(-24);
  readonly knee = new FakeAudioParam(30);
  readonly ratio = new FakeAudioParam(12);
  readonly attack = new FakeAudioParam(0.003);
  readonly release = new FakeAudioParam(0.25);
  readonly reduction = 0;
}

export class FakeBiquad extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeAudioParam(350);
  readonly Q = new FakeAudioParam(1);
  readonly gain = new FakeAudioParam(0);
  readonly detune = new FakeAudioParam(0);
}

export class FakeStereoPanner extends FakeNode {
  readonly pan = new FakeAudioParam(0);
}

export class FakeBuffer {
  private readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData(ch: number) {
    return this.data[ch]!;
  }
  copyToChannel(src: Float32Array, ch: number) {
    this.data[ch]!.set(src);
  }
}

export class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  readonly playbackRate = new FakeAudioParam(1);
  readonly detune = new FakeAudioParam(0);
  loop = false;
  startedAt: number | null = null;
  offset = 0;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  start(when = 0, offset = 0) {
    this.startedAt = when;
    this.offset = offset;
    this.context.sources.push(this);
  }
  stop(when = 0) {
    this.stoppedAt = when;
  }
  addEventListener(type: string, fn: () => void) {
    if (type === 'ended') this.onended = fn;
  }
}

export class FakeOscillator extends FakeNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeAudioParam(440);
  readonly detune = new FakeAudioParam(0);
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  start(when = 0) {
    this.startedAt = when;
    this.context.oscillators.push(this);
  }
  stop(when = 0) {
    if (this.startedAt === null) throw new Error('InvalidStateError: stop() before start()');
    this.stoppedAt = when;
  }
}

export class FakeAudioContext {
  currentTime = 0;
  readonly sampleRate: number;
  state: 'suspended' | 'running' | 'closed' | 'interrupted' = 'suspended';
  baseLatency = 0.01;
  outputLatency = 0.02;
  readonly destination = new FakeNode(this);
  readonly sources: FakeBufferSource[] = [];
  readonly oscillators: FakeOscillator[] = [];
  private readonly listeners = new Map<string, (() => void)[]>();
  resumeCalls = 0;

  constructor(options: { sampleRate?: number } = {}) {
    this.sampleRate = options.sampleRate ?? 48000;
  }

  addEventListener(type: string, fn: () => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  private fire(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }

  async resume() {
    this.resumeCalls += 1;
    this.setState('running');
  }
  async suspend() {
    this.setState('suspended');
  }
  async close() {
    this.setState('closed');
  }
  /** Test helper: the browser or OS changes the state (e.g. an incoming call). */
  setState(state: FakeAudioContext['state']) {
    if (this.state === state) return;
    this.state = state;
    this.fire('statechange');
  }
  /** Test helper: moves the audio clock forward. */
  advance(seconds: number) {
    this.currentTime += seconds;
  }

  createGain() {
    return new FakeGain(this);
  }
  createDynamicsCompressor() {
    return new FakeCompressor(this);
  }
  createBiquadFilter() {
    return new FakeBiquad(this);
  }
  createStereoPanner() {
    return new FakeStereoPanner(this);
  }
  createBufferSource() {
    return new FakeBufferSource(this);
  }
  createOscillator() {
    return new FakeOscillator(this);
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    return new FakeBuffer(channels, length, sampleRate);
  }
}

/** Returns the fake typed as the real thing, for code under test. */
export function asAudioContext(fake: FakeAudioContext): AudioContext {
  return fake as unknown as AudioContext;
}
