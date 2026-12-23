/**
 * HUD of the Paseo del Cocora (PC): the chapter card on entry and the progress
 * line of the loop. Built once; per frame it writes only what changed.
 */
import { element } from './desktopHud';

/** Seconds of driving the chapter card stays. */
const CARD_S = 5;

/** One line of mood per chapter, in driving order. */
const MOODS: readonly string[] = [
  'El valle amanece entre palmas de cera.',
  'Sigue el agua: aquí se cruza más de una vez.',
  'Marcha corta, paciencia y mucha piedra.',
  'El monte se cierra y el camino se vuelve barro.',
  'Arriba de las nubes, con el valle a tus pies.',
  'Silencio, frailejones y suelo blando.',
  'De vuelta al bosque, sin prisa por bajar.',
  'Piedras de río, palmas otra vez y casa.',
];

const KM = new Intl.NumberFormat('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const km = (metres: number): string => KM.format(metres / 1000);

export class DriveHud {
  private readonly card = element('div', { id: 'drive-card', html: '<span></span><strong></strong><p></p>' });
  private readonly line = element('section', {
    id: 'drive-line',
    html: '<header><strong></strong><span></span><span></span></header><div class="bar"><i></i><b></b></div>',
  });
  private readonly cardParts = Array.from(this.card.children) as HTMLElement[];
  private readonly texts = Array.from(this.line.querySelectorAll<HTMLElement>('header > *'));
  private readonly fill = this.line.querySelector('i') as HTMLElement;
  private readonly here = this.line.querySelector('b') as HTMLElement;
  private cardLeft = 0;
  private shownName = '';
  private shownDriven = -1;
  private shownLeft = -1;
  private shownAt = -1;

  constructor() {
    this.line.setAttribute('aria-label', 'Avance del paseo');
    this.card.setAttribute('role', 'status');
    this.line.hidden = true;
    document.body.append(this.line, this.card);
  }

  select(active: boolean): void {
    document.body.classList.toggle('paseo', active);
    this.line.hidden = !active;
    this.hideCard();
  }

  /** Where each chapter starts, as shares of the loop. */
  setChapters(starts: readonly number[]): void {
    const bar = this.line.querySelector('.bar') as HTMLElement;
    for (const tick of bar.querySelectorAll('s')) tick.remove();
    for (const start of starts.slice(1)) {
      const tick = element('s');
      tick.style.left = `${(start * 100).toFixed(2)}%`;
      bar.append(tick);
    }
  }

  showCard(chapter: number, name: string): void {
    const [number, title, mood] = this.cardParts;
    number.textContent = `Capítulo ${chapter + 1} de ${MOODS.length}`;
    title.textContent = name;
    mood.textContent = MOODS[chapter];
    this.card.classList.add('show');
    this.cardLeft = CARD_S;
  }

  hideCard(): void {
    this.card.classList.remove('show');
    this.cardLeft = 0;
  }

  update(dt: number, driving: boolean): void {
    if (this.cardLeft <= 0 || !driving) return;
    this.cardLeft -= dt;
    if (this.cardLeft <= 0) this.card.classList.remove('show');
  }

  /** `at` is the car's share of the loop; distances in metres. */
  progress(at: number, driven: number, left: number, chapter: string): void {
    if (chapter !== this.shownName) this.texts[0].textContent = this.shownName = chapter;
    // Tenths of a kilometre and of a percent: the DOM is touched only when one changes.
    const done = Math.round(driven / 100), togo = Math.round(left / 100), spot = Math.round(at * 1000);
    if (done !== this.shownDriven) {
      this.shownDriven = done;
      this.texts[1].textContent = `${km(driven)} km recorridos`;
    }
    if (togo !== this.shownLeft) {
      this.shownLeft = togo;
      this.texts[2].textContent = `${km(left)} km por delante`;
    }
    if (spot !== this.shownAt) {
      this.shownAt = spot;
      this.fill.style.width = this.here.style.left = `${spot / 10}%`;
    }
  }
}
