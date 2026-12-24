/**
 * Panel de control: sliders generados desde PARAM_SPECS, telemetría en vivo
 * (recorridos, cargas, ángulos) y métricas de puesta a punto calculadas
 * (frecuencia de balanceo y amortiguamiento crítico).
 */
import { PARAM_SPECS, ParamStore, type ParamCapability, type ParamSpec } from '../vehicle/params';
import { rideMetrics, FRONT_KINEMATICS, REAR_KINEMATICS, type AxleKinematics } from '../vehicle/suspension';
import { SPRUNG_MASS_FRONT, SPRUNG_MASS_REAR, type VehicleTelemetry } from '../vehicle/vehicle';
import { LEGACY_HUD, type CarSpec, type HudSpec } from '../vehicle/cars';
import { AID_LATCH_S, redlinePercent, tachFill } from './tach';

function digitsFor(step: number): number {
  return step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
}

export interface PanelActions {
  onReset: () => void;
  onPause: () => void;
  onCamera: () => void;
  onHelp: () => void;
  onTrack: () => void;
  onCar: () => void;
  onMenu: () => void;
  onCollapse: () => void;
  onSound: () => void;
}

function fmt(v: number, digits = 1): string {
  return v.toFixed(digits);
}

/** Transient HUD notice lifetime (E2-S8 design §8.1) [ms]. */
const NOTICE_MS = 2500;

/** Whether the car has a panel capability (cold, once per car switch). */
function hasCapability(spec: CarSpec, cap: ParamCapability): boolean {
  switch (cap) {
    case 'aids':
      return spec.aids !== null;
    case 'hdc':
      return spec.aids !== null && spec.aids.hdc !== null;
    case 'transfer':
      return spec.transfer !== null;
    case 'noTransfer':
      return spec.transfer === null;
  }
}

const SURFACE_BADGE: Record<string, string> = {
  asphalt: '🛣 asfalto',
  dirt: '🏜 tierra',
  grass: '🟢 hierba',
  mud: 'barro',
  rock: 'roca',
  gravel: 'grava',
  shallowWater: 'agua somera',
};

export class Panel {
  private readonly valueEls = new Map<string, HTMLElement>();
  private readonly inputEls = new Map<string, HTMLInputElement>();
  private readonly specByKey = new Map<string, ParamSpec>();
  private sprungFront = SPRUNG_MASS_FRONT;
  private sprungRear = SPRUNG_MASS_REAR;
  private kinFront: AxleKinematics = FRONT_KINEMATICS;
  private kinRear: AxleKinematics = REAR_KINEMATICS;
  private hud: HudSpec = LEGACY_HUD;
  /** HUD transfer badge text per mode of the active car. */
  private transferLabels: readonly string[] = [];
  /**
   * Capability-gated controls (E2-S8 design §8.3, R63): each is shown only for
   * cars with its `ParamSpec.capability` (aid toggles as before R29, HDC,
   * transfer selector, `driveBias` only without a transfer case).
   */
  private readonly capabilityEls: Array<{ el: HTMLElement; cap: ParamCapability }> = [];
  /** Group headers with their controls: a header hides when all its controls are hidden. */
  private readonly groupEls: Array<{ header: HTMLElement; params: HTMLElement[] }> = [];
  private readonly aidHudEls: Array<{
    el: HTMLElement;
    key: 'aidAbs' | 'aidTcs' | 'aidEsp' | 'hdcActive';
    on: boolean;
  }> = [];
  /** Static "ESP OFF" indicator while low range suspends ESP (R46). */
  private hudEspOff: HTMLElement | null = null;
  private espOffShown = false;
  /** HUD transfer badge (R18): shown only for cars with a transfer case. */
  private hudTransfer: HTMLElement | null = null;
  private transferShown = -1;
  private hudNotice: HTMLElement | null = null;
  private noticeTimer = 0;
  private hudRedline: HTMLElement | null = null;
  private readonly wheelBars: Array<{ fill: HTMLElement; num: HTMLElement }> = [];
  private readonly statEls = new Map<string, HTMLElement>();
  private readonly tuneEls = new Map<string, HTMLElement>();
  private readonly hudSpeed: HTMLElement | null;
  private readonly hudGear: HTMLElement | null;
  private readonly hudRpm: HTMLElement | null;
  private readonly hudRpmFill: HTMLElement | null;
  private readonly hudSurface: HTMLElement | null;
  private shownSpeed = NaN;
  private shownGear = NaN;
  private shownRpm = NaN;
  /** Live telemetry is written only while its view can be seen. */
  telemetryVisible = true;
  private lastTelemetry: VehicleTelemetry | null = null;

  constructor(
    private readonly params: ParamStore,
    actions: PanelActions,
  ) {
    const container = document.getElementById('params');
    if (!container) throw new Error('No #params element');

    let currentGroup = '';
    let group: { header: HTMLElement; params: HTMLElement[] } | null = null;
    for (const spec of PARAM_SPECS) {
      if (spec.group !== currentGroup || group === null) {
        currentGroup = spec.group;
        const g = document.createElement('details');
        g.className = 'group';
        g.open = this.groupEls.length === 0;
        g.innerHTML = `<summary>${spec.group}</summary>`;
        container.appendChild(g);
        group = { header: g, params: [] };
        this.groupEls.push(group);
      }
      const paramEl = this.buildParam(spec);
      paramEl.dataset.key = spec.key;
      group.params.push(paramEl);
      if (spec.capability) this.capabilityEls.push({ el: paramEl, cap: spec.capability });
      group.header.appendChild(paramEl);
    }

    this.buildTelemetry();
    this.buildWheelBars();
    this.buildTuneSummary();

    this.hudSpeed = document.getElementById('speed');
    this.hudGear = document.getElementById('gear');
    this.hudRpm = document.getElementById('rpm');
    this.hudRpmFill = document.getElementById('rpm-fill');
    this.hudSurface = document.getElementById('surface');
    this.hudRedline = document.getElementById('rpm-redline');
    const aidHud: Array<[string, 'aidAbs' | 'aidTcs' | 'aidEsp' | 'hdcActive']> = [
      ['aid-abs', 'aidAbs'],
      ['aid-tc', 'aidTcs'],
      ['aid-esp', 'aidEsp'],
      ['aid-hdc', 'hdcActive'],
    ];
    for (const [id, key] of aidHud) {
      const el = document.getElementById(id);
      if (el) this.aidHudEls.push({ el, key, on: false });
    }
    this.hudEspOff = document.getElementById('aid-espoff');
    this.hudTransfer = document.getElementById('transfer');
    this.hudNotice = document.getElementById('hud-notice');

    document.getElementById('btn-reset')?.addEventListener('click', actions.onReset);
    document.getElementById('btn-pause')?.addEventListener('click', actions.onPause);
    document.getElementById('btn-camera')?.addEventListener('click', actions.onCamera);
    document.getElementById('btn-help')?.addEventListener('click', actions.onHelp);
    document.getElementById('btn-track')?.addEventListener('click', actions.onTrack);
    document.getElementById('btn-car')?.addEventListener('click', actions.onCar);
    document.getElementById('btn-menu')?.addEventListener('click', actions.onMenu);
    document.getElementById('btn-collapse')?.addEventListener('click', actions.onCollapse);
    document.getElementById('btn-sound')?.addEventListener('click', actions.onSound);

    this.params.onChange(() => this.updateTuneSummary());
    this.updateTuneSummary();
  }

  private buildParam(spec: ParamSpec): HTMLElement {
    const wrap = document.createElement('label');
    wrap.className = 'param';
    if (spec.help) wrap.dataset.help = spec.help;

    const row = document.createElement('div');
    row.className = 'row';

    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = spec.label;

    const value = document.createElement('span');
    value.className = 'value';
    value.textContent = `${fmt(spec.def, spec.step >= 1 ? 0 : spec.step >= 0.1 ? 1 : 2)} ${spec.unit}`;

    row.append(label, value);

    if (spec.kind === 'select') {
      const select = document.createElement('select');
      const options = spec.options ?? [];
      options.forEach((text, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = text;
        select.appendChild(opt);
      });
      select.value = String(spec.def);
      value.textContent = options[spec.def] ?? '';
      // The store change is routed by its listener (e.g. `transferMode` →
      // `requestTransfer`), which may refuse and revert: read the result back.
      select.addEventListener('change', () => {
        this.params.set(spec.key, Number(select.value));
        const v = this.params.get(spec.key);
        select.value = String(v);
        value.textContent = select.options[v]?.textContent ?? '';
      });
      wrap.append(row, select);
      this.valueEls.set(spec.key, value);
      this.inputEls.set(spec.key, select as unknown as HTMLInputElement);
      this.specByKey.set(spec.key, spec);
      return wrap;
    }

    if (spec.kind === 'toggle') {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = spec.def >= 0.5;
      const text = (on: boolean): string => (on ? 'Activado' : 'Desactivado');
      value.textContent = text(box.checked);
      box.addEventListener('change', () => {
        this.params.set(spec.key, box.checked ? 1 : 0);
        value.textContent = text(box.checked);
      });
      wrap.append(row, box);
      this.valueEls.set(spec.key, value);
      this.inputEls.set(spec.key, box);
      this.specByKey.set(spec.key, spec);
      return wrap;
    }

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(spec.def);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      this.params.set(spec.key, v);
      value.textContent = `${fmt(v, spec.step >= 1 ? 0 : spec.step >= 0.1 ? 1 : 2)} ${spec.unit}`;
    });

    wrap.append(row, input);
    this.valueEls.set(spec.key, value);
    this.inputEls.set(spec.key, input);
    this.specByKey.set(spec.key, spec);
    return wrap;
  }

  /** Refresca todos los sliders tras aplicar un preset (cambio de coche). */
  syncFromStore(): void {
    for (const [key, input] of this.inputEls) {
      const spec = this.specByKey.get(key);
      if (!spec) continue;
      const v = this.params.get(key);
      const value = this.valueEls.get(key);
      if (spec.kind === 'toggle') {
        input.checked = v >= 0.5;
        if (value) value.textContent = input.checked ? 'Activado' : 'Desactivado';
        continue;
      }
      if (spec.kind === 'select') {
        input.value = String(v);
        if (value) value.textContent = (input as unknown as HTMLSelectElement).options[v]?.textContent ?? '';
        continue;
      }
      input.value = String(v);
      if (value) value.textContent = `${fmt(v, digitsFor(spec.step))} ${spec.unit}`;
    }
    this.updateTuneSummary();
  }

  /**
   * Cold, once per car switch: shows each capability-gated control only for
   * cars with that capability (aid toggles R29, HDC, transfer selector and
   * `driveBias` R63), hides group headers left empty, shows the transfer badge
   * only for cars with a transfer case (R18), stores the tach range and
   * positions the red-zone marker (R38).
   */
  setCar(spec: CarSpec): void {
    for (const c of this.capabilityEls) c.el.classList.toggle('hidden', !hasCapability(spec, c.cap));
    for (const g of this.groupEls) {
      g.header.classList.toggle('hidden', g.params.every((el) => el.classList.contains('hidden')));
    }
    if (this.hudTransfer) this.hudTransfer.hidden = spec.transfer === null;
    this.transferShown = -1;
    this.transferLabels = spec.transfer?.labels ?? [];
    // The selector names the modes as this car does.
    const select = this.inputEls.get('transferMode') as unknown as HTMLSelectElement | undefined;
    this.transferLabels.forEach((text, i) => {
      if (select) select.options[i].textContent = text;
    });
    if (this.hudEspOff) this.hudEspOff.style.visibility = 'hidden';
    this.espOffShown = false;
    this.hud = spec.hud;
    const red = redlinePercent(spec.hud);
    if (this.hudRedline) {
      if (red === null) {
        this.hudRedline.style.visibility = 'hidden';
      } else {
        this.hudRedline.style.left = `${red}%`;
        this.hudRedline.style.visibility = 'visible';
      }
    }
    // Aid indicators belong to the previous car until telemetry says otherwise.
    for (const a of this.aidHudEls) {
      a.on = false;
      a.el.style.visibility = 'hidden';
    }
  }

  /** Sprung masses and kinematics of the active car (roll metrics). */
  setRideModel(sprungF: number, sprungR: number, kinF: AxleKinematics, kinR: AxleKinematics): void {
    this.sprungFront = sprungF;
    this.sprungRear = sprungR;
    this.kinFront = kinF;
    this.kinRear = kinR;
    this.updateTuneSummary();
  }

  private buildTelemetry(): void {
    const host = document.getElementById('telemetry');
    if (!host) return;
    const stats: Array<[string, string]> = [
      ['roll', 'Alabeo'],
      ['pitch', 'Cabeceo'],
      ['gLat', 'G lateral'],
      ['gLong', 'G longitudinal'],
    ];
    for (const [key, label] of stats) {
      const el = document.createElement('div');
      el.className = 'stat';
      el.innerHTML = `<div class="k">${label}</div><div class="v">–</div>`;
      host.appendChild(el);
      this.statEls.set(key, el.querySelector('.v') as HTMLElement);
    }
  }

  private buildWheelBars(): void {
    const host = document.getElementById('wheel-bars');
    if (!host) return;
    const names = ['Delantera izq.', 'Delantera der.', 'Trasera izq.', 'Trasera der.'];
    for (let i = 0; i < 4; i++) {
      const row = document.createElement('div');
      row.className = 'wheel-row';
      row.innerHTML = `
        <div class="name">${names[i]}</div>
        <div class="bar"><div class="zero"></div><div class="fill"></div></div>
        <div class="num">0 mm</div>`;
      host.appendChild(row);
      this.wheelBars.push({
        fill: row.querySelector('.fill') as HTMLElement,
        num: row.querySelector('.num') as HTMLElement,
      });
    }
    const note = document.createElement('div');
    note.style.cssText = 'color: var(--muted); font-size: 10px; margin-top: 2px;';
    note.textContent = 'Recorrido de suspensión (mm, relativo al estático)';
    host.appendChild(note);
  }

  private buildTuneSummary(): void {
    const host = document.getElementById('wheel-bars');
    if (!host) return;
    const box = document.createElement('div');
    box.style.cssText = 'margin-top: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 8px;';
    for (const key of ['tuneF', 'tuneR']) {
      const el = document.createElement('div');
      el.className = 'stat';
      el.innerHTML = '<div class="k">–</div><div class="v">–</div>';
      box.appendChild(el);
      this.tuneEls.set(key, el as HTMLElement);
    }
    host.appendChild(box);
  }

  private updateTuneSummary(): void {
    const p = this.params.values;
    const front = rideMetrics(p.fSpring * 1000, p.fBump, p.fRebound, this.kinFront, this.sprungFront);
    const rear = rideMetrics(p.rSpring * 1000, p.rBump, p.rRebound, this.kinRear, this.sprungRear);

    const write = (key: string, title: string, m: typeof front) => {
      const el = this.tuneEls.get(key);
      if (!el) return;
      el.innerHTML = `
        <div class="k">${title}</div>
        <div class="v">${fmt(m.frequency, 2)} <small>Hz</small> · ζ ${fmt(m.zetaBump, 2)}/${fmt(m.zetaRebound, 2)}</div>`;
    };
    write('tuneF', 'Balanceo delantero', front);
    write('tuneR', 'Balanceo trasero', rear);
  }

  /**
   * Transient Spanish HUD notice (E2-S8 design §8.1, R15/R16), cold: written
   * from the transfer request path only, cleared after 2.5 s.
   */
  showNotice(text: string): void {
    const el = this.hudNotice;
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => {
      el.hidden = true;
    }, NOTICE_MS);
  }

  setPaused(paused: boolean): void {
    const btn = document.getElementById('btn-pause');
    if (btn) {
      btn.textContent = paused ? 'Continuar (P)' : 'Pausa (P)';
      btn.classList.toggle('active', paused);
    }
  }

  setCameraLabel(label: string): void {
    const btn = document.getElementById('btn-camera');
    if (btn) btn.textContent = `Cámara: ${label} (C)`;
  }

  setSoundLabel(on: boolean): void {
    const btn = document.getElementById('btn-sound');
    if (btn) {
      btn.textContent = on ? 'Sonido: ON (N)' : 'Sonido: OFF (N)';
      btn.classList.toggle('active', !on);
    }
  }

  setTrackLabel(label: string): void {
    const btn = document.getElementById('btn-track');
    if (btn) btn.textContent = `Circuito: ${label} (T)`;
  }

  setCarLabel(label: string): void {
    const btn = document.getElementById('btn-car');
    if (btn) btn.textContent = `Coche: ${label} (V)`;
  }

  /** Contrae/expande el panel dejando solo la cabecera. Devuelve si queda contraído. */
  toggleCollapsed(): boolean {
    const panel = document.getElementById('panel');
    if (!panel) return false;
    const collapsed = panel.classList.toggle('collapsed');
    // La telemetría vive en su propia ventana, pero se muestra y oculta con
    // el menú de suspensiones.
    document.getElementById('telemetry-panel')?.classList.toggle('hidden', collapsed);
    const btn = document.getElementById('btn-collapse');
    if (btn) {
      btn.textContent = collapsed ? '+' : '–';
      btn.title = collapsed ? 'Expandir panel (O)' : 'Contraer panel (O)';
    }
    return collapsed;
  }

  update(t: VehicleTelemetry): void {
    this.lastTelemetry = t;

    // HUD: velocidad, marcha y régimen
    const speed = Math.round(t.speedKph);
    if (this.hudSpeed && speed !== this.shownSpeed) this.hudSpeed.textContent = String((this.shownSpeed = speed));
    if (this.hudGear && t.gear !== this.shownGear) {
      this.shownGear = t.gear;
      this.hudGear.textContent = t.gear <= 0 ? 'R' : String(t.gear);
    }
    const rpm = Math.round(t.rpm);
    if (this.hudRpm && rpm !== this.shownRpm) this.hudRpm.textContent = String((this.shownRpm = rpm));
    if (this.hudRpmFill) {
      this.hudRpmFill.style.width = `${tachFill(this.hud, t.rpm)}%`;
    }
    // Aid indicators: written only on state change (no per-frame style churn).
    for (const a of this.aidHudEls) {
      const on = t[a.key] < AID_LATCH_S;
      if (on !== a.on) {
        a.on = on;
        a.el.style.visibility = on ? 'visible' : 'hidden';
      }
    }
    if (this.hudEspOff && t.espSuspended !== this.espOffShown) {
      this.espOffShown = t.espSuspended;
      this.hudEspOff.style.visibility = t.espSuspended ? 'visible' : 'hidden';
    }
    if (this.hudTransfer && t.transferMode !== this.transferShown) {
      this.transferShown = t.transferMode;
      this.hudTransfer.textContent = this.transferLabels[t.transferMode] ?? '';
      this.hudTransfer.classList.toggle('road', t.transferMode === 0);
    }
    if (this.hudSurface) this.hudSurface.textContent = SURFACE_BADGE[t.surface] ?? t.surface;

    if (!this.telemetryVisible) return;
    const set = (key: string, text: string) => {
      const el = this.statEls.get(key);
      if (el) el.textContent = text;
    };
    set('roll', `${fmt(t.roll, 1)}°`);
    set('pitch', `${fmt(t.pitch, 1)}°`);
    set('gLat', `${fmt(t.gLat, 2)} g`);
    set('gLong', `${fmt(t.gLong, 2)} g`);

    for (let i = 0; i < this.wheelBars.length; i++) {
      const w = t.wheels[i];
      const bar = this.wheelBars[i];
      if (!w || !bar) continue;
      // recorrido: -75 mm (rebote) .. +95 mm (compresión)
      const norm = Math.max(-1, Math.min(1, w.travel / 95));
      const pct = Math.abs(norm) * 50;
      bar.fill.style.width = `${pct}%`;
      bar.fill.style.left = norm >= 0 ? '50%' : `${50 - pct}%`;
      bar.fill.style.background = w.contact ? 'var(--accent)' : 'var(--bad)';
      bar.num.textContent = `${w.travel >= 0 ? '+' : ''}${fmt(w.travel, 0)} mm`;
    }
  }

  get telemetry(): VehicleTelemetry | null {
    return this.lastTelemetry;
  }
}
