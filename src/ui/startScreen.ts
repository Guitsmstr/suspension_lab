/**
 * PC start screen (E4-S1 R1–R4): the live car behind, every car and track on
 * one screen, one button to drive. Takes over `#menu`, whose phone content is
 * not used on PC.
 */
import { CARS, CAR_ORDER, type CarId } from '../vehicle/cars';
import { RING_TRACK_ID, TRACKS, TRACK_ORDER, trackCenterline, trackLength, type TrackId } from '../world/track';
import { COCORA_TRACK_ID, ROUTE_LENGTH, routePoint } from '../world/cocora/route';
import { element } from './desktopHud';
import { PASEO_CHAPTERS, PASEO_OUTLINE, PASEO_TRACK_ID } from '../world/drive/card';

export interface StartActions {
  onSelectCar: (id: CarId) => void;
  onSelectTrack: (id: TrackId) => void;
  /** Drive from the start (0) or from a chapter of the Paseo. */
  onDrive: (chapter: number) => void;
  onSettings: () => void;
  onControls: () => void;
}

interface CarCopy {
  short: string;
  tag: string;
  text: string;
  drive: string;
  best: string;
}

const CAR_COPY: Record<CarId, CarCopy> = {
  sport: { short: 'Tesla', tag: 'Asfalto', text: 'Eléctrico, bajo y con un empuje inmediato.', drive: 'A las cuatro ruedas', best: 'Asfalto rápido' },
  offroad: { short: 'Todoterreno', tag: 'Tierra', text: 'Pick-up de rally: alta, blanda y sin miedo a los saltos.', drive: 'A las cuatro ruedas', best: 'Tierra y saltos' },
  kwid: { short: 'Kwid', tag: 'Para empezar', text: 'Urbano, ligero y ágil. El más fácil para empezar.', drive: 'Delantera', best: 'Aprender y curvas cerradas' },
  jimny: { short: 'Jimny', tag: 'Barro y rocas', text: 'Pequeño y lento en asfalto, imparable en el monte.', drive: '4x4 con reductora', best: 'Barro, rocas y trochas' },
  prado: { short: 'Prado', tag: 'Gran viajero', text: 'Grande y sereno, con un diésel lleno de par. Pide sitio en los pasos estrechos.', drive: '4x4 permanente con reductora', best: 'Trochas largas y carretera' },
};

const PATH_POINTS = Array.from({ length: PASEO_OUTLINE.length / 2 },
  (_, i) => ({ x: PASEO_OUTLINE[2 * i], z: PASEO_OUTLINE[2 * i + 1] }));
const ALL_TRACKS: readonly TrackId[] = [...TRACK_ORDER, RING_TRACK_ID];
const KM = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });

/** Track outline as an SVG path in a 100 × 100 box, same orientation as the minimap. */
function outline(id: TrackId): string {
  const open = id === COCORA_TRACK_ID;
  const points = id === PASEO_TRACK_ID ? PATH_POINTS : open
    ? Array.from({ length: 121 }, (_, i) => routePoint((i / 120) * ROUTE_LENGTH, 0, { x: 0, z: 0, yaw: 0, halfWidth: 0 }))
    : trackCenterline(TRACKS[id], id === RING_TRACK_ID ? 260 : 140);
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = 86 / Math.max(x1 - x0, z1 - z0);
  const at = (v: number, lo: number, hi: number): string => (50 + (v - (lo + hi) / 2) * scale).toFixed(1);
  return `M${points.map((p) => `${at(p.x, x0, x1)} ${at(p.z, z0, z1)}`).join('L')}${open ? '' : 'Z'}`;
}

function trackFacts(id: TrackId): string {
  const def = TRACKS[id];
  if (id === COCORA_TRACK_ID) return 'Prueba 4x4';
  if (id === PASEO_TRACK_ID) return `Paseo, ${KM.format(trackLength(def) / 1000)} km`;
  const surface = def.surface === 'tierra' ? 'Tierra' : 'Asfalto';
  return `${surface}, ${KM.format(trackLength(def) / 1000)} km`;
}

export class StartScreen {
  private readonly root: HTMLElement;
  private readonly cars = new Map<CarId, HTMLElement>();
  private readonly tracks = new Map<TrackId, HTMLElement>();
  private readonly drive: HTMLButtonElement;
  private readonly carryOn: HTMLButtonElement;
  private chapter = 0;
  private readonly name: HTMLElement;
  private readonly text: HTMLElement;
  private readonly facts: HTMLElement[];

  constructor(actions: StartActions) {
    const root = document.getElementById('menu');
    if (!root) throw new Error('Missing #menu in index.html');
    this.root = root;
    root.setAttribute('aria-label', 'Elige coche y pista');
    root.innerHTML = `
      <header><strong>Suspension Lab</strong><span class="actions">
        <button class="plain" id="home-controls">Controles</button><button class="plain" id="home-settings">Ajustes</button></span></header>
      <section class="hero" aria-live="polite"><h1></h1><p></p>
        <dl><dt>Tracción</dt><dd></dd><dt>Peso</dt><dd></dd><dt>Ideal para</dt><dd></dd></dl></section>
      <section class="pick"><div class="starts"><button class="plain" id="btn-continue" hidden></button>
          <button class="go" id="btn-drive">Conducir</button></div>
        <div><h2>Coche</h2><div class="cards" id="menu-cars"></div></div>
        <div><h2>Pista</h2><div class="cards" id="menu-tracks"></div></div></section>`;
    this.drive = root.querySelector('#btn-drive') as HTMLButtonElement;
    this.carryOn = root.querySelector('#btn-continue') as HTMLButtonElement;
    this.name = root.querySelector('h1') as HTMLElement;
    this.text = root.querySelector('.hero p') as HTMLElement;
    this.facts = Array.from(root.querySelectorAll('.hero dd'));

    const carHost = root.querySelector('#menu-cars') as HTMLElement;
    for (const id of CAR_ORDER) {
      const { short, tag } = CAR_COPY[id];
      const card = element('button', {
        className: 'card',
        html: `<img src="/assets/ui/car-${id}.jpg" alt="" width="320" height="200"><b>${short}</b><span>${tag}</span>`,
      });
      card.dataset.car = id;
      card.addEventListener('click', () => actions.onSelectCar(id));
      carHost.append(card);
      this.cars.set(id, card);
    }
    const trackHost = root.querySelector('#menu-tracks') as HTMLElement;
    for (const id of ALL_TRACKS) {
      const card = element('button', {
        className: 'card',
        html: `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${outline(id)}"/></svg><b>${TRACKS[id].name}</b><span>${trackFacts(id)}</span>`,
      });
      card.dataset.track = id;
      card.title = TRACKS[id].description;
      card.addEventListener('click', () => actions.onSelectTrack(id));
      trackHost.append(card);
      this.tracks.set(id, card);
    }

    this.drive.addEventListener('click', () => actions.onDrive(0));
    this.carryOn.addEventListener('click', () => actions.onDrive(this.chapter));
    root.querySelector('#home-settings')?.addEventListener('click', actions.onSettings);
    root.querySelector('#home-controls')?.addEventListener('click', actions.onControls);
    // Enter drives; on a card that is not selected yet it selects it first.
    root.addEventListener('keydown', (e) => {
      const card = (e.target as HTMLElement).closest('.card');
      if (e.key !== 'Enter' || !card || card.getAttribute('aria-pressed') !== 'true') return;
      e.preventDefault();
      actions.onDrive(this.chapter);
    });
  }

  get open(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(): void {
    this.root.classList.remove('hidden');
    (this.carryOn.hidden ? this.drive : this.carryOn).focus({ preventScroll: true });
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  /** `chapter` is the last one reached on the Paseo; `loading` while its world is on the way. */
  refresh(car: CarId, track: TrackId, chapter: number, loading: boolean): void {
    this.chapter = track === PASEO_TRACK_ID ? chapter : 0;
    this.carryOn.hidden = this.chapter === 0;
    this.carryOn.textContent = `Continuar en ${PASEO_CHAPTERS[chapter]}`;
    this.drive.textContent = this.chapter > 0 ? 'Conducir desde el inicio' : 'Conducir';
    this.drive.disabled = this.carryOn.disabled = loading;
    // With somewhere to continue from, that is the main button.
    this.drive.className = this.chapter > 0 ? 'plain' : 'go';
    this.carryOn.className = 'go';
    const copy = CAR_COPY[car];
    this.name.textContent = CARS[car].name;
    this.text.textContent = copy.text;
    this.facts[0].textContent = copy.drive;
    this.facts[1].textContent = `${CARS[car].mass} kg`;
    this.facts[2].textContent = copy.best;
    for (const [id, el] of this.cars) el.setAttribute('aria-pressed', String(id === car));
    for (const [id, el] of this.tracks) el.setAttribute('aria-pressed', String(id === track));
  }
}
