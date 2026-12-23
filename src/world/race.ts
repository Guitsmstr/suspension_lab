/**
 * Crono y reglas de carrera: tiempo por vuelta, mejor vuelta, aviso de
 * dirección contraria y anulación por saltarse la trazada.
 *
 * Todo sale del mismo seguimiento: la muestra del eje (`trackCenterline`)
 * más cercana al coche, con progreso desenrollado (las vueltas atrás no
 * cuentan). La vuelta solo vale si se pisan los 8 sectores en orden: atajar
 * por la hierba deja sectores sin pisar y la anula. Ir marcha atrás de forma
 * sostenida (>12 m en 3 s) levanta el aviso. No toca la física: solo informa.
 */
import type { TrackDef } from './track';
import { trackCenterline } from './track';

const SAMPLES = 400;
const SECTORS = 8;
/** Retroceso sostenido que dispara el aviso [m en 3 s]. */
const WRONG_WAY_METERS = 12;
const WRONG_WAY_WINDOW = 3;
/**
 * Capacidad del historial de progreso (muestras a ritmo de frame: cubre la
 * ventana de 3 s hasta ~85 fps con margen; al llenarse se sobrescribe la
 * muestra más antigua).
 */
const HISTORY_CAP = 256;

/** Formats seconds as `m:ss.s` (allocates: call only on displayed change). */
export function fmtTime(s: number | null): string {
  if (s === null || !Number.isFinite(s)) return '—';
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

/**
 * Décima numérica antes de formatear: `fmtTime` solo corre cuando la
 * décima en pantalla cambia. `toFixed(1)` redondea la expansión decimal
 * exacta, pero el producto binario `rest * 10` ya viene redondeado: en
 * los bordes x.x5 (p. ej. 9/60 s bajo 0.15) un `Math.round`/`floor`
 * directo voltearía la clave un frame antes de que cambie el texto y la
 * décima quedaría obsoleta varios frames (o saltaría dígitos). Por eso
 * la décima se calcula exacta: `rest * 8 + rest * 2` con el error de
 * TwoSum (`s + e == rest * 10` exacto) y desempate hacia arriba, igual
 * que `toFixed`. El minuto va empaquetado para no perder el cambio
 * 0:60.0 → 1:00.0 (misma décima, distinto texto). Sin asignaciones.
 * El `0` de relleno de `fmtTime` (`rest < 10`) también conmuta el texto
 * (9.99 → "0:09.9" frente a 10.00 → "0:10.0"): va empaquetado o la
 * clave colisionaría en rest = 10.0 exacto.
 *
 * Bit-identity with `fmtTime` (key changes iff the displayed text
 * changes) is proven by the GAP-4 swept-grid test in
 * `scripts/physics-smoke.ts`, covering minute rollover, the `rest < 10`
 * pad flip, and .x5 tie boundaries (see `tenthKey`).
 */
export function tenthKey(current: number): number {
  const minute = Math.floor(current / 60);
  const rest = current - minute * 60;
  const a = rest * 8;
  const b = rest * 2;
  const s = a + b;
  const z = s - a;
  const e = (a - (s - z)) + (b - z);
  const lo = Math.floor(s);
  const d = s - (lo + 0.5) + e;
  return minute * 2048 + (rest < 10 ? 0 : 1024) + (d < 0 ? lo : lo + 1);
}

export class RaceDirector {
  private samples: Array<{ x: number; z: number }> = [];
  /** Longitud de la vuelta [m] (para pasar de muestras a metros). */
  private lapLength = 1;
  private lastIdx = 0;
  /** Progreso desenrollado en unidades de muestra (negativo = hacia atrás). */
  private progress = 0;
  private sectors = new Set<number>();
  /** La vuelta en curso ya no puede valer (teletransporte). */
  private dirtyLap = false;
  private simTime = 0;
  private lapStart = 0;
  private lapCount = 0;
  private last: number | null = null;
  private best: number | null = null;
  private readonly historyT = new Float64Array(HISTORY_CAP);
  private readonly historyP = new Float64Array(HISTORY_CAP);
  /** Índice de la muestra más antigua y nº de muestras válidas. */
  private histHead = 0;
  private histSize = 0;
  private wrongWay = false;
  private warnUntil = 0;
  private warnText = '';
  private shownTime = '';
  /** Décima mostrada (minuto empaquetado + décima redondeada del resto). */
  private shownTenth = -1;

  /** HUD text for the number of closed laps; the PC names the lap under way. */
  lapText: (closed: number) => string = (closed) => `V${closed}`;

  private readonly elTime: HTMLElement | null;
  private readonly elLast: HTMLElement | null;
  private readonly elBest: HTMLElement | null;
  private readonly elLap: HTMLElement | null;
  private readonly elWarn: HTMLElement | null;

  constructor() {
    // Headless seam (harness E3-S1/Layer B): under node `document` doesn't
    // exist; every call site already null-checks, so browser behavior is
    // identical and headless gets nulls. No per-frame cost (constructor only).
    this.elTime = typeof document === 'undefined' ? null : document.getElementById('lap-time');
    this.elLast = typeof document === 'undefined' ? null : document.getElementById('lap-last');
    this.elBest = typeof document === 'undefined' ? null : document.getElementById('lap-best');
    this.elLap = typeof document === 'undefined' ? null : document.getElementById('lap-count');
    this.elWarn = typeof document === 'undefined' ? null : document.getElementById('race-warn');
  }

  /** Cambia de circuito: recalibra el eje y borra tiempos. */
  setTrack(def: TrackDef): void {
    const pts = trackCenterline(def, SAMPLES);
    this.samples = pts;
    let len = 0;
    for (let i = 1; i <= pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i % pts.length];
      len += Math.hypot(b.x - a.x, b.z - a.z);
    }
    this.lapLength = Math.max(1, len);
    this.best = null;
    this.last = null;
    this.reset();
  }

  /** Reaparece en la salida: crono a cero, sin ensuciar la mejor vuelta. */
  reset(): void {
    this.lastIdx = 0;
    this.progress = 0;
    this.sectors.clear();
    this.dirtyLap = false;
    this.lapStart = this.simTime;
    this.lapCount = 0;
    this.histHead = 0;
    this.histSize = 0;
    this.wrongWay = false;
    this.warnUntil = 0;
    this.paint(true);
  }

  update(dt: number, x: number, z: number, speedKph: number): void {
    if (this.samples.length === 0) return;
    this.simTime += dt;
    const n = this.samples.length;

    let best = 1e18;
    let idx = this.lastIdx;
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        idx = i;
      }
    }

    let dIdx = idx - this.lastIdx;
    if (dIdx > n / 2) dIdx -= n;
    else if (dIdx < -n / 2) dIdx += n;

    if (Math.abs(dIdx) > n / 4) {
      // Salto (reaparición, menú): la vuelta en curso ya no vale.
      this.dirtyLap = true;
      this.lastIdx = idx;
    } else {
      const before = Math.floor(this.progress / n);
      this.progress += dIdx;
      this.lastIdx = idx;
      const after = Math.floor(this.progress / n);
      if (after > before) this.crossLine();
    }

    this.sectors.add(Math.floor((idx / n) * SECTORS) % SECTORS);

    if (this.histSize < HISTORY_CAP) {
      const at = (this.histHead + this.histSize) % HISTORY_CAP;
      this.historyT[at] = this.simTime;
      this.historyP[at] = this.progress;
      this.histSize++;
    } else {
      this.historyT[this.histHead] = this.simTime;
      this.historyP[this.histHead] = this.progress;
      this.histHead = (this.histHead + 1) % HISTORY_CAP;
    }
    while (this.histSize > 0 && this.simTime - this.historyT[this.histHead] > WRONG_WAY_WINDOW) {
      this.histHead = (this.histHead + 1) % HISTORY_CAP;
      this.histSize--;
    }
    if (this.histSize > 1) {
      const newest = (this.histHead + this.histSize - 1) % HISTORY_CAP;
      const dp = this.historyP[newest] - this.historyP[this.histHead];
      const meters = (dp / n) * this.lapLength;
      if (!this.wrongWay && meters < -WRONG_WAY_METERS && speedKph > 5) {
        this.wrongWay = true;
      } else if (this.wrongWay && meters > -2) {
        this.wrongWay = false;
      }
    }

    this.paint();
  }

  /** Cruce de meta hacia delante: cierra la vuelta si los sectores cuadran. */
  private crossLine(): void {
    const time = this.simTime - this.lapStart;
    this.lapStart = this.simTime;
    this.lapCount++;
    if (!this.dirtyLap && this.sectors.size >= SECTORS && time > 5) {
      this.last = time;
      if (this.best === null || time < this.best) this.best = time;
    } else {
      this.last = null;
      this.warn('Vuelta no válida — trazada incompleta', 3);
    }
    this.sectors.clear();
    this.dirtyLap = false;
    this.paint(true);
  }

  private warn(text: string, seconds: number): void {
    this.warnText = text;
    this.warnUntil = this.simTime + seconds;
  }

  private paint(force = false): void {
    const current = this.simTime - this.lapStart;
    // Décima numérica antes de formatear (`tenthKey`, misma aritmética que
    // antes, solo reubicada): `fmtTime` solo corre cuando la décima en
    // pantalla cambia. Sin asignaciones en estado estable.
    const tenth = tenthKey(current);
    if (force || tenth !== this.shownTenth) {
      this.shownTenth = tenth;
      const txt = fmtTime(current);
      if (txt !== this.shownTime) {
        this.shownTime = txt;
        if (this.elTime) this.elTime.textContent = txt;
      }
    }
    if (force) {
      if (this.elLast) this.elLast.textContent = fmtTime(this.last);
      if (this.elBest) this.elBest.textContent = fmtTime(this.best);
      if (this.elLap) this.elLap.textContent = this.lapText(this.lapCount);
    }
    if (this.elWarn) {
      let msg: string | null = null;
      if (this.wrongWay) msg = '⬅ Dirección contraria';
      else if (this.simTime < this.warnUntil) msg = this.warnText;
      if (msg) {
        this.elWarn.hidden = false;
        if (this.elWarn.textContent !== msg) this.elWarn.textContent = msg;
      } else if (!this.elWarn.hidden) {
        this.elWarn.hidden = true;
      }
    }
  }

  /**
   * Readonly observability contract for headless tests (R1–R10
   * groundwork). Cold/test-only: each getter reads one scalar field
   * (no allocation, no computation) and is never called from the
   * per-frame `update`/`paint` hot paths.
   */
  get laps(): number {
    return this.lapCount;
  }

  get lastLap(): number | null {
    return this.last;
  }

  get bestLap(): number | null {
    return this.best;
  }

  get isWrongWay(): boolean {
    return this.wrongWay;
  }

  get isDirty(): boolean {
    return this.dirtyLap;
  }

  get sectorCount(): number {
    return this.sectors.size;
  }

  get progressUnits(): number {
    return this.progress;
  }

  get now(): number {
    return this.simTime;
  }

  get lapStartTime(): number {
    return this.lapStart;
  }

  get warnMessage(): string {
    return this.warnText;
  }

  get warnExpiry(): number {
    return this.warnUntil;
  }
}
