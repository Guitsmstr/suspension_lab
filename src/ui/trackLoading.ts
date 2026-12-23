/** A card in the middle of the screen while a world loads, and when it cannot. */
import { element } from './desktopHud';

export class TrackLoading {
  private readonly root = element('div', {
    id: 'track-loading',
    html: '<p></p><i></i><button class="plain">Entendido</button>',
  });
  private readonly text = this.root.querySelector('p') as HTMLElement;
  private readonly close = this.root.querySelector('button') as HTMLElement;

  constructor() {
    this.root.setAttribute('role', 'status');
    this.root.hidden = true;
    this.close.addEventListener('click', () => this.hide());
    document.body.append(this.root);
  }

  /** The card appears only if the wait is long enough to notice. */
  wait(message: string): void {
    this.show(message, false);
  }

  fail(message: string): void {
    this.show(message, true);
  }

  hide(): void {
    this.root.hidden = true;
  }

  private show(message: string, failed: boolean): void {
    this.text.textContent = message;
    this.root.classList.toggle('failed', failed);
    this.root.hidden = false;
  }
}
