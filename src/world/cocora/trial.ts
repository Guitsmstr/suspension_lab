import { TRIAL_RULES } from './route';
import { TrialCorridor, TRIAL_SECTIONS, gateCrossing, type TrialGate } from './trialGeometry';

/** Headless, fixed-tick trial. World/car lifecycle calls start; physics calls step. */
export class TrialDirector {
  private readonly corridor = new TrialCorridor();
  private previousX = 0;
  private previousZ = 0;
  private anchored = false;
  private next = 0;
  private stuckTicks = 0;
  private stuckThisTraversal = false;
  private dirty = false;
  private abandoned = false;
  private _cleared = 0;
  private _clean = 0;
  private _stuck = 0;
  private _resets = 0;

  get cleared(): number { return this._cleared; }
  get clean(): number { return this._clean; }
  get stuck(): number { return this._stuck; }
  get resets(): number { return this._resets; }
  get points(): number { return Math.max(0, this._cleared + this._clean - this._resets); }
  get finished(): boolean { return this._cleared === TRIAL_SECTIONS.length; }
  get gateIndex(): number { return this.next; }
  get nextGate(): TrialGate | null { return this.finished ? null : TRIAL_SECTIONS[this._cleared].gates[this.next]; }
  get isStuck(): boolean { return this.stuckThisTraversal; }
  get needsReentry(): boolean { return this.abandoned; }

  start(x: number, z: number): void {
    this._resets = this._stuck = 0;
    this.restartProgress(x, z);
  }

  respawn(x: number, z: number, deliberate: boolean): void {
    if (this.finished) {
      if (deliberate) this.start(x, z);
      return;
    }
    this._resets++;
    this.restartProgress(x, z);
  }

  private restartProgress(x: number, z: number): void {
    this._cleared = this._clean = this.next = this.stuckTicks = 0;
    this.dirty = this.abandoned = this.stuckThisTraversal = false;
    this.anchor(x, z);
  }

  /** Freeze progress during pause/countdown; anchor to the actual pose before resuming. */
  anchor(x: number, z: number): void {
    this.anchored = Number.isFinite(x) && Number.isFinite(z);
    this.previousX = x;
    this.previousZ = z;
  }

  /** No phantom crossings from a discontinuous correction. Not a respawn. */
  invalidate(x: number, z: number): void {
    if (this.next !== 0) this.abandon();
    this.anchor(x, z);
  }

  private abandon(): void {
    this.next = this.stuckTicks = 0;
    this.stuckThisTraversal = false;
    this.dirty = this.abandoned = true;
  }

  step(x: number, z: number, speed: number, throttle: number, brake: number, frozen = false): void {
    if (this.finished) return;
    const ax = this.previousX;
    const az = this.previousZ;
    const hadAnchor = this.anchored;
    this.anchor(x, z);
    if (frozen || !hadAnchor) return;
    const dx = x - ax;
    const dz = z - az;
    if (!this.anchored || dx * dx + dz * dz > TRIAL_RULES.maxStepDistance ** 2) {
      this.invalidate(x, z);
      return;
    }
    const gates = TRIAL_SECTIONS[this._cleared].gates;
    let start = 0;
    if (this.next === 0) {
      start = gateCrossing(gates[0], ax, az, dx, dz, 1);
      if (start < 0) return;
      this.next = 1;
      this.abandoned = false;
    } else if (gateCrossing(gates[0], ax, az, dx, dz, -1) >= 0) {
      this.abandon();
      return;
    }
    const exit = gateCrossing(gates[gates.length - 1], ax, az, dx, dz, 1);
    if (!this.corridor.contains(this._cleared, ax, az, dx, dz, start, exit < 0 ? 1 : exit)) {
      this.abandon();
      return;
    }
    let last = start;
    while (this.next < gates.length) {
      const hit = gateCrossing(gates[this.next], ax, az, dx, dz, 1);
      if (hit < last || exit >= 0 && hit > exit) break;
      this.next++;
      last = hit;
    }
    if (this.next === gates.length) {
      this._cleared++;
      if (!this.dirty) this._clean++;
      this.next = this.stuckTicks = 0;
      this.dirty = this.stuckThisTraversal = false;
    } else if (exit >= 0) {
      this.abandon();
    } else if (throttle >= TRIAL_RULES.stuckThrottle && brake === 0 && speed < TRIAL_RULES.stuckSpeed) {
      if (!this.stuckThisTraversal && ++this.stuckTicks === TRIAL_RULES.stuckTicks) {
        this.stuckThisTraversal = this.dirty = true;
        this._stuck++;
      }
    } else {
      this.stuckTicks = 0;
    }
  }
}
