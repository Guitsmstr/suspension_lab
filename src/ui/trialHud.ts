import { COCORA_SECTIONS } from '../world/cocora/route';
import type { TrialDirector } from '../world/cocora/trial';

const TITLE = COCORA_SECTIONS.map((section, i) => `${i + 1}. ${section.label}`);
const PROGRESS = Array.from({ length: COCORA_SECTIONS.length + 1 }, (_, i) => `${i}/${COCORA_SECTIONS.length}`);
const FINISH = 'Prueba completada';
const STUCK = 'Atascado';
const REENTRY = 'Saliste del tramo; vuelve a la entrada';

export class TrialHud {
  private readonly root = document.getElementById('trial-hud')!;
  private readonly lap = document.getElementById('lap-hud')!;
  private readonly wrongWay = document.getElementById('race-warn')!;
  private readonly label = document.getElementById('trial-section')!;
  private readonly hint = document.getElementById('trial-hint')!;
  private readonly progress = document.getElementById('trial-cleared')!;
  private readonly clean = document.getElementById('trial-clean')!;
  private readonly stuck = document.getElementById('trial-stuck')!;
  private readonly resets = document.getElementById('trial-resets')!;
  private readonly points = document.getElementById('trial-points')!;
  /** One mark per section (PC layout only). */
  private readonly steps = Array.from(this.root.querySelectorAll('.trial-steps i'));
  private lastSection = -1;
  private lastHint = '';
  private lastClean = -1;
  private lastStuck = -1;
  private lastResets = -1;
  private lastPoints = -1;

  select(active: boolean): void {
    document.body.classList.toggle('cocora', active);
    this.root.hidden = !active;
    this.lap.hidden = active;
    if (active) this.wrongWay.hidden = true;
  }

  update(trial: TrialDirector): void {
    const i = trial.cleared;
    if (i !== this.lastSection) {
      this.lastSection = i;
      this.label.textContent = trial.finished ? FINISH : TITLE[i];
      this.progress.textContent = PROGRESS[i];
      for (let k = 0; k < this.steps.length; k++) this.steps[k].className = k < i ? 'done' : k === i ? 'now' : '';
    }
    const hint = trial.finished ? '' : trial.needsReentry ? REENTRY : trial.isStuck ? STUCK : COCORA_SECTIONS[i].hint;
    if (hint !== this.lastHint) this.hint.textContent = this.lastHint = hint;
    if (trial.clean !== this.lastClean) this.clean.textContent = String(this.lastClean = trial.clean);
    if (trial.stuck !== this.lastStuck) this.stuck.textContent = String(this.lastStuck = trial.stuck);
    if (trial.resets !== this.lastResets) this.resets.textContent = String(this.lastResets = trial.resets);
    if (trial.points !== this.lastPoints) this.points.textContent = String(this.lastPoints = trial.points);
  }
}
