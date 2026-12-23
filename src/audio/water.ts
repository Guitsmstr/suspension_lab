import type { TrailWheelSample } from '../vehicle/vehicle';
import { streamEarsInto, type StreamEars, type StreamHearer } from './streamField';

/** Seconds of each loop. Its file also carries `WRAP` seconds of the loop at both ends. */
const LOOP_SECONDS = {
  water_brook_loop: 9, water_rapid_loop: 7, water_slosh_loop: 7, water_wash_loop: 5, water_stones_loop: 5,
} as const;
const WRAP = 0.1;
/** Takes in each one-shot file and the seconds between them. */
const TAKES = {
  water_splash: { count: 6, slot: 0.8 },
  water_knock: { count: 8, slot: 0.25 },
} as const;

type WaterLoop = keyof typeof LOOP_SECONDS;
type WaterHit = keyof typeof TAKES;
export type WaterLayer = WaterLoop | WaterHit;
export const WATER_LAYERS = [...Object.keys(LOOP_SECONDS), ...Object.keys(TAKES)] as readonly WaterLayer[];

/** Static mix of the water layers, set against the engine loop. */
const MIX = { brook: 0.38, rapid: 0.45, slosh: 0.42, wash: 0.75, stones: 0.45, splash: 0.4, knock: 0.75 };

/** Immersion that counts as a wheel entering the water [m]. */
const ENTRY_DEPTH = 0.03;
/** Shortest time between two splashes and between two knocks [s]. */
const SPLASH_GAP = 0.09, KNOCK_GAP = 0.08;

function ramp(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Loudness of the wheel layers, 0..1, and the metres of stony bed rolled over per second. */
export interface WheelWater { slosh: number; wash: number; stones: number; rolled: number }

/**
 * What the wheels do to the water (allocation-free): a crawl laps and turns
 * stones, speed blends into a rushing wash. A stopped car is silent.
 */
export function wheelWaterInto(wheels: readonly Readonly<TrailWheelSample>[], out: WheelWater): WheelWater {
  let plough = 0, pace = 0, rolled = 0;
  for (let i = 0; i < wheels.length; i++) {
    const w = wheels[i];
    if (w.kind !== 'shallowWater' || w.immersion <= 0) continue;
    const v = w.speed + 0.5 * Math.min(6, w.slipSpeed);
    plough += w.immersion * v;
    rolled += v * Math.min(1, w.normalLoad / 2500);
    if (v > pace) pace = v;
  }
  const moving = ramp(0.05, 0.6, pace), fast = ramp(1.2, 5.5, pace);
  out.slosh = moving * (1 - 0.6 * fast) * Math.sqrt(Math.min(1, plough / 1.2));
  out.wash = fast * Math.sqrt(Math.min(1, plough / 4.5));
  out.stones = moving * Math.sqrt(Math.min(1, rolled / 14));
  out.rolled = moving * rolled;
  return out;
}

/** The output is untouched below this level and rounds off towards 1 above it. */
const KNEE = 0.8;
/** Widest input the ceiling accepts, and points of its curve. */
const CEILING_RANGE = 4, CEILING_POINTS = 8193;

/** Output ceiling (pure): the identity up to `KNEE`, never above 1. */
export function softCeiling(x: number): number {
  const over = Math.abs(x) - KNEE;
  return over <= 0 ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh(over / (1 - KNEE)));
}

/** Cold: a node that applies `softCeiling` on the way to `target`. */
export function buildCeiling(ctx: BaseAudioContext, target: AudioNode): AudioNode {
  const input = ctx.createGain(), shaper = ctx.createWaveShaper();
  input.gain.value = 1 / CEILING_RANGE;
  shaper.curve = Float32Array.from({ length: CEILING_POINTS },
    (_, i) => softCeiling(CEILING_RANGE * (2 * i / (CEILING_POINTS - 1) - 1)));
  input.connect(shaper).connect(target);
  return input;
}

interface Voice { source: AudioBufferSourceNode; gain: GainNode }

interface Rig {
  bus: GainNode;
  voices: Voice[];
  brookLeft: GainNode;
  brookRight: GainNode;
  rapidLeft: GainNode;
  rapidRight: GainNode;
  air: BiquadFilterNode;
  slosh: Voice;
  wash: Voice;
  spray: BiquadFilterNode;
  stones: Voice;
}

/**
 * Water of the trail worlds: the streams around the listener and the wheels
 * in the fords. Recordings load on the first visit; the nodes live only while
 * such a world is open, so other tracks neither fetch nor mix anything.
 */
export class WaterAudio {
  /** The running water of the open world. */
  hear: StreamHearer = streamEarsInto;
  private readonly buffers = new Map<WaterLayer, AudioBuffer>();
  private open = false;
  private rig: Rig | null = null;
  private readonly ears: StreamEars = { brookLeft: 0, brookRight: 0, rapidLeft: 0, rapidRight: 0, distance: 0 };
  private readonly wheels: WheelWater = { slosh: 0, wash: 0, stones: 0, rolled: 0 };
  /** Per wheel: 1 in water, 0 dry, -1 unknown after a respawn (no splash). */
  private readonly wet = new Int8Array(4).fill(-1);
  private splashAt = 0;
  private knockAt = 0;
  /** Metres of bed left before the next knock. */
  private untilKnock = 0;
  private lastTake = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly target: AudioNode,
    private readonly load: (name: WaterLayer) => Promise<AudioBuffer | null>,
  ) {}

  /** Cold (track entry): loads what is missing, then starts every loop silent. */
  async enter(): Promise<void> {
    this.open = true;
    await Promise.all(WATER_LAYERS.map(async (name) => {
      const buffer = this.buffers.has(name) ? null : await this.load(name);
      if (buffer) this.buffers.set(name, buffer);
    }));
    if (this.open && this.rig === null && this.buffers.size === WATER_LAYERS.length) this.rig = this.build();
  }

  /** Cold (track exit): fades out and releases the nodes. */
  leave(): void {
    this.open = false;
    const rig = this.rig;
    if (rig === null) return;
    this.rig = null;
    const now = this.ctx.currentTime;
    rig.bus.gain.setTargetAtTime(0, now, 0.05);
    rig.voices[0].source.onended = () => rig.bus.disconnect();
    for (const voice of rig.voices) voice.source.stop(now + 0.5);
  }

  private build(): Rig {
    const { ctx } = this;
    const bus = ctx.createGain();
    bus.connect(this.target);
    const lowpass = (): BiquadFilterNode => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.connect(bus);
      return filter;
    };
    const voices: Voice[] = [];
    const voice = (name: WaterLoop, into: AudioNode, ear = 0, rate = 1, offset = 0): Voice => {
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = this.buffers.get(name)!;
      source.loop = true;
      source.loopStart = WRAP;
      source.loopEnd = WRAP + LOOP_SECONDS[name];
      source.playbackRate.value = rate;
      gain.gain.value = 0;
      source.connect(gain).connect(into, 0, ear);
      source.start(0, WRAP + offset);
      voices.push({ source, gain });
      return voices[voices.length - 1];
    };
    const air = lowpass(), spray = lowpass(), ears = ctx.createChannelMerger(2);
    ears.connect(air);
    // Each ear plays its own stretch of the loop at its own rate: wide water that never repeats exactly.
    return {
      bus, voices, air, spray,
      brookLeft: voice('water_brook_loop', ears, 0).gain,
      brookRight: voice('water_brook_loop', ears, 1, 0.96, 4.3).gain,
      rapidLeft: voice('water_rapid_loop', ears, 0).gain,
      rapidRight: voice('water_rapid_loop', ears, 1, 0.96, 3.1).gain,
      slosh: voice('water_slosh_loop', bus),
      wash: voice('water_wash_loop', spray),
      stones: voice('water_stones_loop', bus),
    };
  }

  /** Per frame, zero allocations unless a splash or a knock starts. `rightX`/`rightZ`: the listener's right. */
  update(dt: number, samples: readonly Readonly<TrailWheelSample>[], ear: Readonly<{ x: number; y: number; z: number }>,
    rightX: number, rightZ: number, active: boolean): void {
    const rig = this.rig;
    if (rig === null) return;
    const now = this.ctx.currentTime, on = active ? 1 : 0;

    const s = this.hear(ear.x, ear.y, ear.z, rightX, rightZ, this.ears);
    rig.brookLeft.gain.setTargetAtTime(on * MIX.brook * s.brookLeft, now, 0.12);
    rig.brookRight.gain.setTargetAtTime(on * MIX.brook * s.brookRight, now, 0.12);
    rig.rapidLeft.gain.setTargetAtTime(on * MIX.rapid * s.rapidLeft, now, 0.12);
    rig.rapidRight.gain.setTargetAtTime(on * MIX.rapid * s.rapidRight, now, 0.12);
    // Air and grass take the sparkle first.
    rig.air.frequency.setTargetAtTime(2200 + 13800 * Math.exp(-s.distance / 22), now, 0.12);

    const w = wheelWaterInto(samples, this.wheels);
    // The wash also sets the pitch and brightness of the rest: the harder the water is thrown, the higher.
    const fast = w.wash;
    // Water keeps falling for a moment after the wheel has gone.
    rig.slosh.gain.gain.setTargetAtTime(on * MIX.slosh * w.slosh, now, w.slosh > 0 ? 0.08 : 0.25);
    rig.slosh.source.playbackRate.setTargetAtTime(0.85 + 0.35 * fast, now, 0.1);
    rig.wash.gain.gain.setTargetAtTime(on * MIX.wash * w.wash, now, w.wash > 0 ? 0.06 : 0.3);
    rig.wash.source.playbackRate.setTargetAtTime(0.8 + 0.3 * fast, now, 0.1);
    rig.spray.frequency.setTargetAtTime(2500 + 12500 * fast, now, 0.1);
    rig.stones.gain.gain.setTargetAtTime(on * MIX.stones * w.stones, now, 0.05);
    rig.stones.source.playbackRate.setTargetAtTime(0.6 + 0.35 * fast, now, 0.1);
    if (!active) return;

    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      const before = this.wet[i];
      if (sample.kind === null) this.wet[i] = -1;
      else if (sample.immersion > ENTRY_DEPTH) this.wet[i] = 1;
      else if (sample.immersion <= 0) this.wet[i] = 0;
      if (before === 0 && this.wet[i] === 1 && sample.speed > 0.4 && now >= this.splashAt) {
        const hard = ramp(0.4, 7, sample.speed);
        this.splashAt = now + SPLASH_GAP;
        this.hit('water_splash', MIX.splash * (0.3 + 0.7 * hard), 1.15 - 0.3 * hard + 0.16 * (Math.random() - 0.5));
      }
    }
    this.untilKnock -= w.rolled * dt;
    if (w.rolled > 0 && this.untilKnock <= 0 && now >= this.knockAt) {
      this.untilKnock = 0.5 + 1.1 * Math.random();
      this.knockAt = now + KNOCK_GAP;
      // Mostly small stones: the square makes a loud one rare. Slower than recorded, so they
      // weigh more. The wash buries them at speed.
      const weight = Math.random() ** 2;
      this.hit('water_knock', MIX.knock * w.stones * (1 - 0.6 * fast) * (0.25 + 0.75 * weight), 0.9 - 0.4 * weight);
    }
  }

  /** Plays one take of `name`, never the same twice in a row. */
  private hit(name: WaterHit, level: number, rate: number): void {
    const rig = this.rig;
    if (rig === null) return;
    const { count, slot } = TAKES[name];
    this.lastTake = (this.lastTake + 1 + Math.floor(Math.random() * (count - 1))) % count;
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    source.buffer = this.buffers.get(name)!;
    source.playbackRate.value = rate;
    gain.gain.value = level;
    source.connect(gain).connect(rig.bus);
    source.start(0, this.lastTake * slot, slot);
  }
}
