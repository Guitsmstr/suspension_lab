/**
 * PC driving HUD (E4-S1 R6–R10). Rearranges the shared HUD nodes of
 * `index.html` once at boot and adds the PC-only ones. Ids stay the same, so
 * `Panel`, `RaceDirector` and `TrialHud` keep writing to them unaware.
 */
import './desktop.css';
import { COCORA_SECTIONS } from '../world/cocora/route';

/** Seconds of real driving before the key help goes away (R9). */
const KEY_HELP_S = 4;
const FPS_PERIOD_S = 0.5;

const AID_LABELS: Array<[id: string, label: string]> = [
  ['aid-tc', 'Tracción'],
  ['aid-esp', 'Estabilidad'],
  ['aid-hdc', 'Descenso'],
  ['aid-espoff', 'Sin estabilidad'],
];

function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in index.html`);
  return el;
}

export function element(tag: string, props: { id?: string; className?: string; html?: string } = {}): HTMLElement {
  const el = document.createElement(tag);
  if (props.id) el.id = props.id;
  if (props.className) el.className = props.className;
  if (props.html !== undefined) el.innerHTML = props.html;
  return el;
}

export class DesktopHud {
  private readonly keyHelp: HTMLElement;
  private readonly transferHelp: HTMLElement;
  private readonly lookHelp: HTMLElement;
  private readonly fps: HTMLElement;
  private readonly cruise: HTMLElement;
  private cruiseShown = -1;
  private helpLeft = 0;
  private frames = 0;
  private frameTime = 0;

  constructor(onPause: () => void) {
    document.body.classList.add('desktop');
    this.arrangeDash();
    this.cruise = element('span', { id: 'cruise', html: 'Crucero <b></b>' });
    this.cruise.hidden = true;
    byId('speed').parentElement?.append(this.cruise);
    this.arrangeLaps();
    this.arrangeTrial();

    const pause = element('button', { id: 'hud-pause', html: '<kbd>Esc</kbd>&ensp;Pausa' });
    pause.addEventListener('click', () => {
      pause.blur();
      onPause();
    });
    this.keyHelp = element('div', {
      id: 'key-help',
      html:
        '<span><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> conducir</span>' +
        '<span><kbd>Espacio</kbd> freno de mano</span><span><kbd>E</kbd> crucero</span><span class="extra"><kbd>R</kbd> reiniciar</span>' +
        '<span class="extra"><kbd>C</kbd> cámara</span><span id="key-help-transfer"><kbd>L</kbd> 4x4</span>' +
        '<span id="key-help-look"><kbd>Ratón</kbd> mirar alrededor</span>',
    });
    this.keyHelp.hidden = true;
    this.fps = element('div', { id: 'fps' });
    this.fps.hidden = true;
    document.body.append(pause, this.keyHelp, this.fps);
    this.transferHelp = byId('key-help-transfer');
    this.lookHelp = byId('key-help-look');
  }

  private arrangeDash(): void {
    const hud = byId('hud');
    const gear = hud.querySelector('.gear') as HTMLElement;
    const rpm = byId('rpm');
    const transfer = byId('transfer');
    const text = element('span', { className: 'rpm-text' });
    text.append(rpm, ' rpm');
    const foot = element('div', { className: 'hud-foot' });
    foot.append(transfer, byId('aids'), text);
    gear.replaceChildren(byId('gear'), 'marcha');
    hud.append(foot);
    for (const [id, label] of AID_LABELS) byId(id).textContent = label;
  }

  private arrangeLaps(): void {
    const laps = byId('lap-hud');
    const line = laps.querySelector('.lap') as HTMLElement;
    const sub = laps.querySelector('.lap-sub') as HTMLElement;
    byId('lap-count').className = 'k';
    line.replaceChildren(byId('lap-count'), byId('lap-time'));
    const cell = (label: string, id: string): HTMLElement[] => {
      byId(id).className = 'v';
      return [element('span', { className: 'k', html: label }), byId(id)];
    };
    sub.replaceChildren(...cell('Mejor', 'lap-best'), ...cell('Última', 'lap-last'));
    // `#hud` is transformed on phones and boxed here: laps live on their own.
    document.body.append(laps);
  }

  private arrangeTrial(): void {
    const root = byId('trial-hud');
    const score = element('section', { id: 'trial-score' });
    const row = (label: string, id: string): HTMLElement => {
      const line = element('div');
      line.append(element('span', { className: 'k', html: label }), byId(id));
      return line;
    };
    score.append(row('Puntos', 'trial-points'), row('Tramos', 'trial-cleared'), row('Limpios', 'trial-clean'),
      row('Atascos', 'trial-stuck'), row('Reinicios', 'trial-resets'));
    root.querySelector('.trial-counts')?.remove();
    root.prepend(element('div', { className: 'trial-steps', html: '<i></i>'.repeat(COCORA_SECTIONS.length) }));
    document.body.append(score);
  }

  setTransfer(available: boolean): void {
    this.transferHelp.hidden = !available;
  }

  /** Speed kept by the cruise mode [km/h], or −1 while it is off. */
  setCruise(kph: number): void {
    if (kph === this.cruiseShown) return;
    this.cruiseShown = kph;
    this.cruise.hidden = kph < 0;
    if (kph >= 0) this.cruise.lastElementChild!.textContent = String(kph);
  }

  setMap(visible: boolean): void {
    document.body.classList.toggle('no-map', !visible);
  }

  setFps(visible: boolean): void {
    this.fps.hidden = !visible;
    this.frames = this.frameTime = 0;
    this.fps.textContent = '… fps';
  }

  /** The mouse turns the head only in the driver's seat (E2-S20). */
  setSeated(seated: boolean): void {
    this.lookHelp.hidden = !seated;
  }

  /** Shows the basic keys until the player has driven for a few seconds. */
  startKeyHelp(): void {
    this.helpLeft = KEY_HELP_S;
    this.keyHelp.hidden = false;
  }

  hideKeyHelp(): void {
    this.helpLeft = 0;
    this.keyHelp.hidden = true;
  }

  /** Per frame; touches the DOM only when the help ends or the counter ticks. */
  update(dt: number, driving: boolean, speedKph: number): void {
    if (this.helpLeft > 0 && driving && speedKph > 5) {
      this.helpLeft -= dt;
      if (this.helpLeft <= 0) this.keyHelp.hidden = true;
    }
    if (this.fps.hidden) return;
    this.frames++;
    this.frameTime += dt;
    if (this.frameTime < FPS_PERIOD_S) return;
    this.fps.textContent = `${Math.round(this.frames / this.frameTime)} fps`;
    this.frames = this.frameTime = 0;
  }
}
