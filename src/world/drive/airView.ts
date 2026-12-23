import * as THREE from 'three';
import { AIR, VALLEY_AIR } from '../cocora/air';
import { COCORA_VIEW } from '../cocora/route';
import type { Environment, Mood } from '../environment';
import { AIR_VALUES, airOn, AT } from './airs';
import type { DriveSky } from './driveSky';

/** Time in which the air follows the car [s]. */
const EASE = 1.8;

/** Writes the air of the place where the car is into what the shaders share, and gives it back at the end. */
export class AirView {
  private readonly now = new Float64Array(AIR_VALUES);
  private readonly aim = new Float64Array(AIR_VALUES);
  private readonly sun = new THREE.Color();

  /** Takes the air of `s` at once. */
  jump(s: number, sky: DriveSky): void {
    airOn(s, this.now);
    this.write(sky);
  }

  follow(dt: number, s: number, sky: DriveSky): void {
    const { now, aim } = this, share = 1 - Math.exp(-dt / EASE);
    airOn(s, aim);
    for (let k = 0; k < AIR_VALUES; k++) now[k] += (aim[k] - now[k]) * share;
    this.write(sky);
  }

  /** What the car itself is lit by: under cloud the sun is weaker for it too. */
  relight({ sun }: Environment, scene: THREE.Scene, renderer: THREE.WebGLRenderer, mood: Readonly<Mood>): void {
    const { now } = this;
    sun.color.copy(this.sun);
    sun.intensity = mood.sunIntensity * this.open;
    scene.environmentIntensity = mood.environmentIntensity * now[AT.mirror];
    renderer.toneMappingExposure = mood.exposure * now[AT.exposure];
  }

  /** Share of the sun that reaches open ground. */
  private get open(): number {
    return this.now[AT.cover + 1] / VALLEY_AIR.cover[1];
  }

  private write(sky: DriveSky): void {
    const { now, open } = this;
    AIR.airThick.value.fromArray(now, AT.haze);
    AIR.airMist.value.fromArray(now, AT.mist);
    // The lamp already carries what the clouds take from all of it.
    AIR.airCover.value.set(now[AT.cover] / open, now[AT.cover + 1] / open, now[AT.cover + 2]);
    AIR.airVeil.value = now[AT.veil];
    AIR.airTint.value.fromArray(now, AT.tint);
    AIR.airSky.value.fromArray(now, AT.sky);
    AIR.airBounce.value.fromArray(now, AT.bounce);
    AIR.airHaze.value.fromArray(now, AT.hazeColor);
    this.sun.fromArray(now, AT.sun);
    sky.sea.value = now[AT.sea];
    sky.banks.value = now[AT.banks];
    sky.shafts.value = now[AT.shafts];
    sky.update();
  }

  /** The air of the trial, which shares these uniforms. */
  restore(): void {
    AIR.airThick.value.set(...VALLEY_AIR.haze);
    AIR.airMist.value.set(...VALLEY_AIR.mist);
    AIR.airCover.value.set(...VALLEY_AIR.cover);
    AIR.airVeil.value = VALLEY_AIR.veil;
    AIR.airTint.value.set(...VALLEY_AIR.tint);
    AIR.airSky.value.set(...VALLEY_AIR.sky);
    AIR.airBounce.value.set(...VALLEY_AIR.bounce);
    AIR.airHaze.value.setHex(COCORA_VIEW.fogColor);
  }
}
