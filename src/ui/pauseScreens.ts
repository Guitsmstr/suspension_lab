/**
 * PC pause menu and settings (E4-S1 R11, R14, R15, R19). Built once; every
 * value lives in `SettingsStore` or `GameAudio`, these screens only show it.
 */
import type { Settings, SettingsStore } from './settings';
import { element } from './desktopHud';
import { hasCabin, onboardLabel } from './onboardView';

export type SettingsTab = 'graphics' | 'sound' | 'view' | 'keys';

export interface PauseActions {
  onResume: () => void;
  onRestart: () => void;
  onChapters: () => void;
  onHome: () => void;
  onTune: () => void;
  onSettings: (tab: SettingsTab) => void;
}

export interface SoundControl {
  volume: () => number;
  setVolume: (v: number) => void;
  muted: () => boolean;
  setMuted: (muted: boolean) => void;
}

const KEYS: ReadonlyArray<[action: string, keys: string[]]> = [
  ['Acelerar', ['W', '↑']],
  ['Frenar y marcha atrás', ['S', '↓']],
  ['Girar', ['A', 'D', '←', '→']],
  ['Freno de mano', ['Espacio']],
  ['Modo crucero', ['E']],
  ['Girar más (prueba)', ['Shift']],
  ['Reiniciar', ['R']],
  ['Pausa y volver', ['Esc', 'P']],
  ['Cambiar cámara', ['C']],
  ['Cambiar tracción 4x4', ['L']],
  ['Menú de coche y pista', ['M']],
  ['Siguiente coche', ['V']],
  ['Siguiente pista', ['T']],
  ['Puesta a punto', ['O']],
  ['Silenciar', ['N']],
  ['Ver controles', ['H']],
];

const kbd = (keys: string[]): string => keys.map((k) => `<kbd>${k}</kbd>`).join(' ');

export class PauseMenu {
  private readonly root: HTMLElement;
  private readonly place: HTMLElement;

  constructor(actions: PauseActions) {
    this.root = element('section', {
      id: 'pause',
      className: 'hidden',
      html: `<div class="side"><h1>Pausa</h1><p></p>
        <button class="go" data-do="resume">Continuar <kbd>Esc</kbd></button>
        <button class="plain" data-do="restart"><span></span> <kbd>R</kbd></button>
        <button class="plain" data-do="chapters">Empezar desde…</button>
        <button class="plain" data-do="home">Cambiar coche o pista <kbd>M</kbd></button>
        <button class="plain" data-do="tune">Puesta a punto <kbd>O</kbd></button>
        <button class="plain" data-do="settings">Ajustes</button>
        <button class="plain" data-do="keys">Controles <kbd>H</kbd></button></div>`,
    });
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Pausa');
    this.place = this.root.querySelector('p') as HTMLElement;
    const run: Record<string, () => void> = {
      resume: actions.onResume,
      restart: actions.onRestart,
      chapters: actions.onChapters,
      home: actions.onHome,
      tune: actions.onTune,
      settings: () => actions.onSettings('graphics'),
      keys: () => actions.onSettings('keys'),
    };
    this.root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
      if (button) run[button.dataset.do ?? '']?.();
    });
    document.body.append(this.root);
  }

  /** A trip has chapters to start from, and its reset returns to the trail. */
  show(place: string, trip: boolean): void {
    this.place.textContent = place;
    this.root.querySelector('[data-do="restart"] span')!.textContent = trip ? 'Volver al camino' : 'Reiniciar';
    this.root.querySelector('[data-do="chapters"]')!.classList.toggle('hidden', !trip);
    this.root.classList.remove('hidden');
    this.root.querySelector<HTMLElement>('.go')?.focus();
  }

  hide(): void {
    this.root.classList.add('hidden');
  }
}

type SwitchKey = 'map' | 'keyHelp' | 'fps';

const TABS: ReadonlyArray<[SettingsTab, string]> = [
  ['graphics', 'Gráficos'],
  ['sound', 'Sonido'],
  ['view', 'Cámara y pantalla'],
  ['keys', 'Controles'],
];

function choice(key: keyof Settings, value: string, title: string, text = ''): string {
  return `<button class="choice" data-set="${key}" data-value="${value}"><b>${title}</b>${text && `<span>${text}</span>`}</button>`;
}

function toggle(id: string, title: string, text: string): string {
  return `<label class="line"><span><b>${title}</b><small>${text}</small></span><input type="checkbox" role="switch" id="${id}"></label>`;
}

export class SettingsScreen {
  private readonly root: HTMLElement;
  private readonly volume: HTMLInputElement;
  private readonly volumeText: HTMLElement;
  private readonly mute: HTMLInputElement;

  constructor(
    private readonly store: SettingsStore,
    private readonly sound: SoundControl,
    onCamera: (mode: Settings['camera']) => void,
    onClose: () => void,
  ) {
    this.root = element('section', {
      id: 'settings',
      className: 'hidden',
      html: `<div class="sheet"><header><h1>Ajustes</h1><button class="plain" data-close>Cerrar <kbd>Esc</kbd></button></header>
        <div class="tabs" role="tablist">${TABS.map(([id, label]) => `<button role="tab" id="tab-${id}" data-tab="${id}" aria-controls="page-${id}">${label}</button>`).join('')}</div>
        <div class="page" role="tabpanel" id="page-graphics" aria-labelledby="tab-graphics"><h2>Calidad gráfica</h2>
          <div class="choices two">${choice('graphics', 'high', 'Alta', 'Sombras, vegetación completa y máxima nitidez')}${choice('graphics', 'low', 'Baja', 'Sin sombras y con menos detalle, para que vaya más fluido')}</div>
          <p>Se aplica al momento en todas las pistas y se recuerda la próxima vez. No cambia cómo se conduce el coche.</p>
          ${toggle('set-fps', 'Mostrar fotogramas por segundo', 'Un contador pequeño arriba a la derecha')}</div>
        <div class="page" role="tabpanel" id="page-sound" aria-labelledby="tab-sound"><h2>Sonido</h2>
          <label class="line"><span><b>Volumen general</b></span><input type="range" id="set-volume" min="0" max="100" step="5"><output id="set-volume-text"></output></label>
          ${toggle('set-mute', 'Silenciar todo', 'También con la tecla N')}</div>
        <div class="page" role="tabpanel" id="page-view" aria-labelledby="tab-view"><h2>Cámara</h2>
          <div class="choices three">${choice('camera', 'chase', 'Detrás')}${choice('camera', 'hood', 'Capó')}${choice('camera', 'orbit', 'Libre')}</div>
          <p>La cámara libre se mueve arrastrando con el ratón. La rueda acerca y aleja.</p>
          <p data-seat>Como conductor, arrastra con el ratón para mirar alrededor. Doble clic para volver a mirar al frente.</p>
          ${toggle('set-map', 'Mostrar el mapa', 'Abajo a la izquierda, mientras conduces')}
          ${toggle('set-keyHelp', 'Ayuda de teclas al empezar', 'Desaparece sola cuando arrancas')}</div>
        <div class="page" role="tabpanel" id="page-keys" aria-labelledby="tab-keys"><h2>Controles</h2>
          <dl>${KEYS.map(([action, keys]) => `<div><dt>${action}</dt><dd>${kbd(keys)}</dd></div>`).join('')}<div data-seat><dt>Mirar alrededor</dt><dd><kbd>Ratón</kbd></dd></div></dl>
          <p>En modo crucero el coche mantiene su velocidad. Cada toque de W o S la sube o la baja un poco; si mantienes la tecla, cambia poco a poco. El freno de mano lo apaga.</p></div></div>`,
    });
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Ajustes');
    document.body.append(this.root);

    const input = (id: string): HTMLInputElement => this.root.querySelector(`#${id}`) as HTMLInputElement;
    this.volume = input('set-volume');
    this.volumeText = this.root.querySelector('#set-volume-text') as HTMLElement;
    this.mute = input('set-mute');
    this.volume.addEventListener('input', () => {
      sound.setVolume(Number(this.volume.value) / 100);
      this.refresh();
    });
    this.mute.addEventListener('change', () => sound.setMuted(this.mute.checked));
    for (const key of ['map', 'keyHelp', 'fps'] satisfies SwitchKey[]) {
      input(`set-${key}`).addEventListener('change', (e) => store.set(key, (e.target as HTMLInputElement).checked));
    }
    this.root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!button) return;
      const { tab, set, value, close } = button.dataset;
      if (close !== undefined) onClose();
      else if (tab) this.select(tab as SettingsTab);
      else if (set === 'graphics') store.set('graphics', value as Settings['graphics']);
      else if (set === 'camera') onCamera(value as Settings['camera']);
      this.refresh();
    });
    // Up and down move between the tabs, as in any vertical tab list.
    this.root.querySelector('.tabs')?.addEventListener('keydown', (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[(e as KeyboardEvent).key];
      if (!step) return;
      e.preventDefault();
      const at = TABS.findIndex(([id]) => id === (e.target as HTMLElement).dataset.tab);
      this.select(TABS[(at + step + TABS.length) % TABS.length][0]);
    });
    store.onChange(() => this.refresh());
  }

  show(tab: SettingsTab): void {
    this.root.classList.remove('hidden');
    this.refresh();
    this.select(tab);
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  private select(tab: SettingsTab): void {
    for (const [id] of TABS) {
      const button = this.root.querySelector<HTMLElement>(`#tab-${id}`);
      button?.setAttribute('aria-selected', String(id === tab));
      if (button) button.tabIndex = id === tab ? 0 : -1;
      if (id === tab) button?.focus();
      this.root.querySelector(`#page-${id}`)?.classList.toggle('hidden', id !== tab);
    }
  }

  private refresh(): void {
    const car = this.store.get('car');
    this.root.querySelector('[data-value="hood"] b')!.textContent = onboardLabel(car);
    for (const help of this.root.querySelectorAll<HTMLElement>('[data-seat]')) help.hidden = !hasCabin(car);
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-set]')) {
      button.setAttribute('aria-pressed', String(this.store.get(button.dataset.set as keyof Settings) === button.dataset.value));
    }
    for (const key of ['map', 'keyHelp', 'fps'] satisfies SwitchKey[]) {
      (this.root.querySelector(`#set-${key}`) as HTMLInputElement).checked = this.store.get(key);
    }
    const percent = Math.round(this.sound.volume() * 100);
    this.volume.value = String(percent);
    this.volumeText.textContent = `${percent} %`;
    this.mute.checked = this.sound.muted();
  }
}
