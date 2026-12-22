import type { TrailWheelSample } from '../vehicle/vehicle';

/** Wheel water work that gives full splash volume (Σ immersion·speed) [m²/s]. */
const FULL_SPLASH = 1.6;

/** 0..1 loudness of the wheels ploughing water: how deep and how fast (allocation-free). */
export function splashLevel(wheels: readonly Readonly<TrailWheelSample>[]): number {
  let work = 0;
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i];
    if (w.kind === 'shallowWater' && w.immersion > 0) work += w.immersion * (w.speed + 0.5 * Math.min(6, w.slipSpeed));
  }
  return Math.min(1, Math.sqrt(work / FULL_SPLASH));
}

export interface SplashRig {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  out: GainNode;
}

/**
 * Cold-built splash layer: a 3 s loop of surging noise with drop "bloops",
 * through a low-pass that opens with the splash. Synthesised, so there is no
 * asset to load. Silent until its gain is driven.
 */
export function buildSplash(ctx: BaseAudioContext, target: AudioNode): SplashRig {
  const rate = ctx.sampleRate, n = rate * 3;
  const buffer = ctx.createBuffer(1, n, rate);
  const data = buffer.getChannelData(0);
  let seed = 0x5eed;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  // Whole cycles per loop keep the surge seamless.
  const surge = (i: number): number => 0.62 + 0.2 * Math.sin((2 * Math.PI * 13 * i) / n) + 0.18 * Math.sin((2 * Math.PI * 29 * i) / n + 1.3);
  let soft = 0;
  for (let i = 0; i < n; i++) {
    const white = random() * 2 - 1;
    soft += (white - soft) * 0.22;
    data[i] = (soft * 0.75 + white * 0.12) * surge(i);
  }
  for (let d = 0; d < 90; d++) {
    const from = Math.floor(random() * n), length = Math.floor(rate * (0.02 + random() * 0.05));
    const pitch = 420 + random() * 1300, level = 0.05 + random() * 0.13;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      data[(from + i) % n] += level * Math.sin(2 * Math.PI * pitch * (1 + 5 * t) * t) * (1 - i / length) ** 2;
    }
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  const out = ctx.createGain();
  out.gain.value = 0;
  source.connect(filter).connect(out).connect(target);
  source.start();
  return { source, filter, out };
}
