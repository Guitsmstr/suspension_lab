/**
 * PC tuning drawer (E4-S1 R20/R21): turns the shared `#panel` into one side
 * drawer with the generated controls, the live telemetry and a restore button.
 * Built before `Panel`, which fills `#params`, `#telemetry` and `#wheel-bars`.
 */
import { element } from './desktopHud';

/** Drawer width; the view and the HUD move over by the same amount. */
export const DRAWER_PX = 380;

export class TuneDrawer {
  private readonly root: HTMLElement;

  constructor(onClose: () => void, onRestore: () => void) {
    const root = document.getElementById('panel');
    const params = document.getElementById('params');
    const telemetry = document.getElementById('telemetry-panel');
    if (!root || !params || !telemetry) throw new Error('Missing tuning nodes in index.html');
    this.root = root;
    root.setAttribute('aria-label', 'Puesta a punto');
    root.style.width = `${DRAWER_PX}px`;

    const head = element('header', {
      html: '<h1>Puesta a punto</h1><button class="plain">Cerrar <kbd>O</kbd></button>',
    });
    head.querySelector('button')?.addEventListener('click', onClose);
    const live = element('details', { className: 'group', html: '<summary>Telemetría en vivo</summary>' });
    telemetry.querySelector('h2')?.remove();
    live.append(telemetry);
    const restore = element('button', { id: 'btn-restore', className: 'plain', html: 'Restaurar valores del coche' });
    restore.addEventListener('click', onRestore);
    root.replaceChildren(head, element('p', { html: 'Los cambios se sienten al instante, sin parar el coche.' }), params, live, restore);

    // A chosen option gives the keyboard back to the car.
    root.addEventListener('change', (e) => {
      if (e.target instanceof HTMLSelectElement) e.target.blur();
    });
    // After a mouse adjustment the arrow keys go back to steering the car.
    root.addEventListener('pointerup', () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && !(active instanceof HTMLSelectElement)) window.setTimeout(() => active.blur());
    });
  }

  setOpen(open: boolean): void {
    this.root.classList.toggle('open', open);
  }
}
