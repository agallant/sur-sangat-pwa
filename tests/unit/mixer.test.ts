import { describe, expect, it } from 'vitest';
import { AudioMixer } from '../../src/audio/AudioMixer';
import { volumeToGain } from '../../src/audio/gain';
import { FakeAudioContext, type FakeGain } from '../fakes/fakeAudioContext';

function setup() {
  const ctx = new FakeAudioContext();
  const mixer = new AudioMixer(ctx as unknown as AudioContext, { volume: 100, muted: false });
  return { ctx, mixer };
}

describe('AudioMixer', () => {
  it('routes channels through master and the limiter to the destination', () => {
    const { ctx, mixer } = setup();
    const ch = mixer.channel('tanpura');
    expect((ch.input as unknown as FakeGain).connections).toContain(mixer.master);
    expect((mixer.master as unknown as FakeGain).connections).toContain(mixer.limiter);
    expect((mixer.limiter as unknown as FakeGain).connections).toContain(ctx.destination);
  });

  it('gives each instrument an independent volume and mute', () => {
    const { mixer } = setup();
    const tabla = mixer.channel('tabla', { volume: 50, muted: false });
    const tanpura = mixer.channel('tanpura', { volume: 90, muted: false });
    expect(tabla.input.gain.value).toBeCloseTo(volumeToGain(50));
    expect(tanpura.input.gain.value).toBeCloseTo(volumeToGain(90));
    tabla.set({ muted: true });
    expect(tabla.input.gain.value).toBe(0);
    expect(tanpura.input.gain.value).toBeCloseTo(volumeToGain(90));
    tabla.set({ muted: false });
    expect(tabla.input.gain.value).toBeCloseTo(volumeToGain(50));
  });

  it('returns the same channel for the same instrument', () => {
    const { mixer } = setup();
    expect(mixer.channel('tabla')).toBe(mixer.channel('tabla'));
  });

  it('applies master volume and mute with smooth ramps', () => {
    const { mixer } = setup();
    mixer.setMaster({ volume: 40 });
    expect(mixer.master.gain.value).toBeCloseTo(volumeToGain(40));
    mixer.setMaster({ muted: true });
    expect(mixer.master.gain.value).toBe(0);
    const types = (mixer.master.gain as unknown as { events: { type: string }[] }).events.map((e) => e.type);
    expect(types).toContain('target');
  });
});
