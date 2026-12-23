/**
 * Parámetros ajustables en vivo desde la UI.
 * Cada especificación define rango, unidad y grupo para generar el panel.
 */
export interface ParamSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  def: number;
  group: string;
  /** What moving the control does, in plain words (PC tuning drawer). */
  help?: string;
  /**
   * UI control: 'range' slider (default), 0/1 'toggle' checkbox or 'select'
   * (value = index into `options`).
   */
  kind?: 'range' | 'toggle' | 'select';
  /** Option labels of a 'select' control (value = index). */
  options?: string[];
  /**
   * Car capability that shows the control (E2-S8 design §8.3); omitted =
   * always shown. `aids`: cars with driver aids; `hdc`: cars with hill descent
   * control; `transfer` / `noTransfer`: cars with / without a transfer case.
   */
  capability?: ParamCapability;
}

/** Car capabilities that gate panel controls (E2-S8 design §8.3, R63). */
export type ParamCapability = 'aids' | 'transfer' | 'hdc' | 'noTransfer';

export type ParamValues = Record<string, number>;

export const PARAM_SPECS: ParamSpec[] = [
  // ---- Suspensión delantera (valores "en muelle", multiplicados por MR² al volante) ----
  {
    key: 'fSpring',
    label: 'Rigidez del muelle',
    unit: 'N/mm',
    min: 15,
    max: 85,
    step: 0.5,
    def: 30,
    group: 'Suspensión delantera',
    help: 'Más duro: responde antes. Más blando: absorbe mejor.',
  },
  {
    key: 'fBump',
    label: 'Amortiguación compresión',
    unit: 'N·s/m',
    min: 400,
    max: 8000,
    step: 50,
    def: 3100,
    group: 'Suspensión delantera',
    help: 'Frena la rueda al subir por un bache.',
  },
  {
    key: 'fRebound',
    label: 'Amortiguación rebote',
    unit: 'N·s/m',
    min: 800,
    max: 14000,
    step: 50,
    def: 4800,
    group: 'Suspensión delantera',
    help: 'Frena la rueda al volver a bajar.',
  },
  {
    key: 'fArb',
    label: 'Barra estabilizadora',
    unit: 'N/mm',
    min: 0,
    max: 70,
    step: 0.5,
    def: 20,
    group: 'Suspensión delantera',
    help: 'Más dura: se inclina menos en curva, pero gira menos.',
  },
  {
    key: 'fPreload',
    label: 'Precarga (altura)',
    unit: 'mm',
    min: -35,
    max: 35,
    step: 1,
    def: 0,
    group: 'Suspensión delantera',
    help: 'Sube o baja la parte delantera.',
  },

  // ---- Suspensión trasera ----
  {
    key: 'rSpring',
    label: 'Rigidez del muelle',
    unit: 'N/mm',
    min: 15,
    max: 90,
    step: 0.5,
    def: 38,
    group: 'Suspensión trasera',
    help: 'Más duro: la cola se mueve antes. Más blando: absorbe mejor.',
  },
  {
    key: 'rBump',
    label: 'Amortiguación compresión',
    unit: 'N·s/m',
    min: 400,
    max: 8000,
    step: 50,
    def: 2900,
    group: 'Suspensión trasera',
    help: 'Frena la rueda al subir por un bache.',
  },
  {
    key: 'rRebound',
    label: 'Amortiguación rebote',
    unit: 'N·s/m',
    min: 800,
    max: 14000,
    step: 50,
    def: 4550,
    group: 'Suspensión trasera',
    help: 'Frena la rueda al volver a bajar.',
  },
  {
    key: 'rArb',
    label: 'Barra estabilizadora',
    unit: 'N/mm',
    min: 0,
    max: 70,
    step: 0.5,
    def: 15,
    group: 'Suspensión trasera',
    help: 'Más dura: se inclina menos, pero la cola derrapa antes.',
  },
  {
    key: 'rPreload',
    label: 'Precarga (altura)',
    unit: 'mm',
    min: -35,
    max: 35,
    step: 1,
    def: 0,
    group: 'Suspensión trasera',
    help: 'Sube o baja la parte trasera.',
  },

  // ---- Neumáticos (compuesto; la superficie multiplica aparte: ver surface.ts) ----
  {
    key: 'tireMu',
    label: 'Agarre del compuesto μ',
    unit: '',
    min: 0.6,
    max: 1.6,
    step: 0.01,
    def: 1.05,
    group: 'Neumáticos',
    help: 'Más alto: se agarra más. Más bajo: patina antes.',
  },
  {
    key: 'tireVertStiff',
    label: 'Rigidez vertical',
    unit: 'N/mm',
    min: 120,
    max: 520,
    step: 5,
    def: 240,
    group: 'Neumáticos',
  },
  {
    key: 'tireVertDamp',
    label: 'Amortiguación del neumático',
    unit: 'N·s/m',
    min: 100,
    max: 3000,
    step: 25,
    def: 700,
    group: 'Neumáticos',
  },
  {
    key: 'tireLoadSens',
    label: 'Caída de μ con la carga',
    unit: '',
    min: 0.05,
    max: 0.3,
    step: 0.01,
    def: 0.15,
    group: 'Neumáticos',
  },

  // ---- Tren motriz ----
  {
    key: 'enginePower',
    label: 'Par motor',
    unit: '×',
    min: 0.3,
    max: 2,
    step: 0.05,
    def: 1,
    group: 'Tren motriz',
    help: 'Multiplica la fuerza del motor.',
  },
  {
    key: 'driveBias',
    label: 'Reparto de tracción al eje del.',
    unit: '',
    min: 0,
    max: 1,
    step: 0.01,
    def: 0,
    group: 'Tren motriz',
    help: '0 empuja solo atrás; 1 empuja solo adelante.',
    // Hidden for cars with a transfer case: the mode sets the split (R63).
    capability: 'noTransfer',
  },
  {
    // E2-S8 R17: transfer mode 2H / 4H / 4L. The physics never reads this
    // value; a change routes through `Vehicle.requestTransfer` (R15/R16).
    key: 'transferMode',
    label: 'Tracción',
    unit: '',
    min: 0,
    max: 2,
    step: 1,
    def: 0,
    group: 'Tren motriz',
    kind: 'select',
    options: ['2H', '4H', '4L'],
    capability: 'transfer',
  },
  {
    key: 'brakeStrength',
    label: 'Fuerza de frenado',
    unit: '×',
    min: 0.3,
    max: 2,
    step: 0.05,
    def: 1,
    group: 'Tren motriz',
    help: 'Más alto: frena más, pero bloquea antes.',
  },

  // ---- Dirección y entorno ----
  {
    key: 'steerLock',
    label: 'Ángulo máximo de dirección',
    unit: '°',
    min: 15,
    max: 50,
    step: 1,
    def: 32,
    group: 'Dirección y entorno',
    help: 'Cuánto giran las ruedas como máximo.',
  },
  {
    key: 'roughness',
    label: 'Rugosidad del terreno',
    unit: '×',
    min: 0,
    max: 2,
    step: 0.05,
    def: 0.5,
    group: 'Dirección y entorno',
    help: 'Más alto: más baches en el terreno.',
  },

  // ---- Driver aids (E2-S2 R27): 0/1 toggles, global default off; aid-equipped
  // cars switch them on in their preset. Cars with `aids: null` ignore them. ----
  {
    key: 'aidAbs',
    label: 'ABS',
    unit: '',
    min: 0,
    max: 1,
    step: 1,
    def: 0,
    group: 'Ayudas a la conducción',
    kind: 'toggle',
    capability: 'aids',
  },
  {
    key: 'aidTcs',
    label: 'Control de tracción',
    unit: '',
    min: 0,
    max: 1,
    step: 1,
    def: 0,
    group: 'Ayudas a la conducción',
    kind: 'toggle',
    capability: 'aids',
  },
  {
    key: 'aidEsp',
    label: 'ESP',
    unit: '',
    min: 0,
    max: 1,
    step: 1,
    def: 0,
    group: 'Ayudas a la conducción',
    kind: 'toggle',
    capability: 'aids',
  },
  {
    // E2-S8 R44/R45: the real HDC is a push-button that starts off.
    key: 'aidHdc',
    label: 'Control de descenso (HDC)',
    unit: '',
    min: 0,
    max: 1,
    step: 1,
    def: 0,
    group: 'Ayudas a la conducción',
    kind: 'toggle',
    capability: 'hdc',
  },
];

export const DEFAULTS: ParamValues = Object.fromEntries(
  PARAM_SPECS.map((s) => [s.key, s.def]),
);

export class ParamStore {
  readonly values: ParamValues = { ...DEFAULTS };
  private listeners = new Set<(key: string, value: number) => void>();

  get(key: string): number {
    return this.values[key] ?? DEFAULTS[key] ?? 0;
  }

  set(key: string, value: number): void {
    if (this.values[key] === value) return;
    this.values[key] = value;
    for (const fn of this.listeners) fn(key, value);
  }

  reset(): void {
    for (const [k, v] of Object.entries(DEFAULTS)) this.set(k, v);
  }

  /** Aplica el preset de un coche (solo las claves que trae el preset). */
  applyPreset(preset: Record<string, number>): void {
    for (const [k, v] of Object.entries(preset)) {
      if (k in this.values) this.set(k, v);
    }
  }

  onChange(fn: (key: string, value: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
