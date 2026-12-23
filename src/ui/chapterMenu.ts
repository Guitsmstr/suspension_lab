/** "Empezar desde…": the eight chapters of the Paseo, over the pause menu (PC). */
import { element } from './desktopHud';

export interface ChapterEntry {
  readonly name: string;
  readonly km: number;
  /** Height of the land, above the drive's own datum [m]. */
  readonly height: number;
}

const KM = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
/** Altitude of the land's datum, so heights read as in the real valley [m above sea level]. */
const VALLEY_ALTITUDE = 2400;
/** Chapters per row, as laid out by the stylesheet. */
const COLUMNS = 2;

export class ChapterMenu {
  private readonly root: HTMLElement;
  private readonly list: HTMLElement;

  constructor(onPick: (chapter: number) => void, onClose: () => void) {
    this.root = element('section', {
      id: 'chapters',
      className: 'hidden',
      html: `<div class="sheet"><header><h1>Empezar desde…</h1><button class="plain" data-close>Cerrar <kbd>Esc</kbd></button></header>
        <ol></ol></div>`,
    });
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Empezar desde un capítulo');
    this.list = this.root.querySelector('ol') as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button');
      if (button?.dataset.chapter !== undefined) onPick(Number(button.dataset.chapter));
      else if (button?.dataset.close !== undefined) onClose();
    });
    this.list.addEventListener('keydown', (e) => {
      const step = { ArrowUp: -COLUMNS, ArrowDown: COLUMNS, ArrowLeft: -1, ArrowRight: 1 }[e.key];
      const buttons = Array.from(this.list.querySelectorAll('button'));
      const next = step === undefined ? undefined : buttons[buttons.indexOf(e.target as HTMLButtonElement) + step];
      if (!next) return;
      e.preventDefault();
      next.focus();
    });
    document.body.append(this.root);
  }

  show(chapters: readonly ChapterEntry[], current: string): void {
    this.list.innerHTML = chapters.map(({ name, km, height }, i) =>
      `<li><button data-chapter="${i}"${name === current ? ' aria-current="true"' : ''}><em>${i + 1}</em><b>${name}</b>
        <span>km ${KM.format(km)} · ${Math.round(VALLEY_ALTITUDE + height)} m s. n. m.</span></button></li>`).join('');
    this.root.classList.remove('hidden');
    this.list.querySelector<HTMLElement>('[aria-current], button')?.focus();
  }

  hide(): void {
    this.root.classList.add('hidden');
  }
}
