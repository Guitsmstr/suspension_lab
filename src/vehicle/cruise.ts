/**
 * Cruise mode (E2-S22): the pedals of a keyboard are all or nothing, so here
 * they choose a speed instead, and the car keeps it with a gentle foot. A tap
 * changes the speed a little; holding changes it steadily, and braking for
 * longer brakes harder. Steps with the physics; no allocations.
 */
export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  testMode?: boolean;
}

/** Slowest speed kept [km/h]; below it the car stops. */
export const CRUISE_MIN = 3;
export const CRUISE_MAX = 130;
/** A pedal is held, not tapped, after this long [s]. */
const HOLD = 0.35;
/** Change of the chosen speed while a pedal is held, at first and `GROW` seconds later [km/h per s]. */
const FASTER = [6, 14] as const;
const SLOWER = [9, 34] as const;
const GROW = 1.2;
/** While a pedal is held the chosen speed stays this close to that of the car [km/h]. */
const LEAD = 7;
/** How gently the car moves to a speed chosen with taps [m/s²]. */
const EASE_UP = 1.3;
const EASE_DOWN = 2;
/** The foot: share of the pedal per m/s of error, and per m/s and second. */
const KP = 0.4;
const KI = 0.25;
/** Share of the pedal at which it starts on the brake: less is left to the engine. */
const COAST = 0.08;
/** How fast each pedal moves [1/s]. */
const PRESS = 1.8;
const RELEASE = 6;
/** Below 1.5 m/s: pressing harder than this at rest would select reverse. */
const CREEP_BRAKE = 0.48;
/** At rest [m/s]. */
const STILL = 0.25;

/** Speed one tap away: fine at a crawl, coarser on the road [km/h]. */
export function cruiseStep(kph: number, up: boolean): number {
  if (up && kph < CRUISE_MIN) return CRUISE_MIN;
  const step = kph < 10 || (!up && kph === 10) ? 1 : kph < 40 || (!up && kph === 40) ? 2 : 5;
  const next = up ? (Math.floor(kph / step) + 1) * step : (Math.ceil(kph / step) - 1) * step;
  return next < CRUISE_MIN ? 0 : Math.min(CRUISE_MAX, next);
}

export class CruiseControl {
  active = false;
  /** Chosen speed [km/h]. */
  target = 0;
  /** What the car is given instead of the player's pedals. */
  readonly out: Required<DriveInput> = { throttle: 0, brake: 0, steer: 0, handbrake: false, testMode: false };
  /** Pedal in use: 1 throttle, −1 brake, 0 none. */
  private pedal = 0;
  private held = 0;
  /** The pedal down when it was switched on belongs to the driving before. */
  private stale = false;
  /** Speed asked for right now [m/s], on its way to the chosen one. */
  private wanted = 0;
  private push = 0;

  /** Switches it on at the present speed [m/s], or off. */
  toggle(speed: number): void {
    if (this.active) return this.off();
    const kph = Math.round(speed * 3.6);
    this.active = this.stale = true;
    this.target = kph < CRUISE_MIN ? 0 : Math.min(CRUISE_MAX, kph);
    this.wanted = Math.max(0, speed);
    this.pedal = this.held = this.push = 0;
    this.out.throttle = this.out.brake = 0;
  }

  off(): void {
    this.active = false;
  }

  /** One physics step: `speed` is forward [m/s]. Returns the input for the car. */
  step(dt: number, input: Readonly<DriveInput>, speed: number): Readonly<DriveInput> {
    if (this.active && input.handbrake) this.off();
    if (!this.active) return input;
    this.choose(dt, input, speed * 3.6);
    const { out } = this, goal = this.target / 3.6;
    // Braking on purpose is followed at once; everything else is eased in.
    if (this.pedal < 0 && this.held > HOLD) this.wanted = Math.min(this.wanted, goal);
    else this.wanted += Math.max(-EASE_DOWN * dt, Math.min(EASE_UP * dt, goal - this.wanted));

    out.steer = input.steer;
    out.testMode = input.testMode === true;
    out.handbrake = this.target === 0 && Math.abs(speed) < STILL;
    let foot = 0;
    if (out.handbrake) this.push = 0;
    else {
      const error = this.wanted - speed;
      // What was needed for a climb is let go quickly behind its crest.
      this.push += (error * this.push < 0 ? 3 : 1) * KI * error * dt;
      this.push = Math.max(-0.5, Math.min(1, this.push));
      foot = this.target === 0 ? Math.min(0, KP * error + this.push) - 0.1 : KP * error + this.push;
    }
    const gas = Math.max(0, Math.min(1, foot)), most = Math.abs(speed) < 1.5 ? CREEP_BRAKE : 1;
    out.throttle = slew(out.throttle, gas, dt);
    out.brake = out.handbrake ? 0.3 : Math.min(most, slew(out.brake, Math.max(0, Math.min(1, -foot - COAST)), dt));
    return out;
  }

  /** The pedals change the chosen speed. */
  private choose(dt: number, input: Readonly<DriveInput>, kph: number): void {
    const pedal = input.brake > 0.5 ? -1 : input.throttle > 0.5 ? 1 : 0;
    if (this.stale) {
      this.stale = pedal !== 0;
      return;
    }
    if (pedal !== this.pedal) {
      // Let go after holding: that speed is the one to keep.
      if (this.pedal !== 0 && this.held > HOLD) this.settle(Math.max(kph - 2, Math.min(kph + 2, this.target)));
      this.pedal = pedal;
      this.held = 0;
      if (pedal > 0) this.target = cruiseStep(this.target, true);
      // On a climb the car may be far below the chosen speed; braking counts from where it is.
      else if (pedal < 0) this.target = cruiseStep(this.target > kph + 3 ? Math.max(0, Math.round(kph)) : this.target, false);
      return;
    }
    if (pedal === 0) return;
    this.held += dt;
    if (this.held <= HOLD) return;
    const [first, last] = pedal > 0 ? FASTER : SLOWER, rate = first + (last - first) * Math.min(1, (this.held - HOLD) / GROW);
    if (pedal > 0) this.target = Math.max(this.target, Math.min(CRUISE_MAX, kph + LEAD, this.target + rate * dt));
    else {
      this.target = Math.max(0, this.target - rate * dt);
      if (this.target < CRUISE_MIN) this.target = 0;
    }
  }

  private settle(kph: number): void {
    const whole = Math.round(kph);
    this.target = this.target === 0 || whole < CRUISE_MIN ? 0 : Math.min(CRUISE_MAX, whole);
  }
}

function slew(from: number, to: number, dt: number): number {
  return from + Math.max(-RELEASE * dt, Math.min(PRESS * dt, to - from));
}
