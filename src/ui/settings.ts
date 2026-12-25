/**
 * Player preferences kept between visits (E4-S1 R5). One validated record in
 * `localStorage`: a missing, corrupt or outdated value falls back to its own
 * default and never breaks the boot. The volume keeps its own key (`GameAudio`).
 */
import { CAR_ORDER, type CarId } from '../vehicle/cars';
import { RING_TRACK_ID, TRACK_ORDER, type TrackId } from '../world/track';
import type { CameraMode } from '../render/cameraRig';
import { PASEO_CHAPTERS } from '../world/drive/card';

export type GraphicsLevel = 'high' | 'low';

export interface Settings {
  graphics: GraphicsLevel;
  camera: CameraMode;
  map: boolean;
  keyHelp: boolean;
  fps: boolean;
  car: CarId;
  track: TrackId;
  /** Last chapter of the Paseo del Cocora reached, from 0. */
  chapter: number;
}

export const SETTINGS_KEY = 'suspension-lab:settings:v1';

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  graphics: 'high',
  camera: 'chase',
  map: true,
  keyHelp: true,
  fps: false,
  car: 'sport',
  track: 'monaco',
  chapter: 0,
};

const ALLOWED: { readonly [K in keyof Settings]: readonly Settings[K][] } = {
  graphics: ['high', 'low'],
  camera: ['chase', 'hood', 'orbit'],
  map: [true, false],
  keyHelp: [true, false],
  fps: [true, false],
  car: CAR_ORDER,
  track: [...TRACK_ORDER, RING_TRACK_ID],
  chapter: PASEO_CHAPTERS.map((_, i) => i),
};

/** Parses a stored record field by field; anything unknown takes its default. */
export function parseSettings(raw: string | null): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  let data: unknown;
  try {
    data = raw === null ? null : JSON.parse(raw);
  } catch {
    return out;
  }
  if (typeof data !== 'object' || data === null) return out;
  const record = data as Record<string, unknown>;
  const take = <K extends keyof Settings>(key: K): void => {
    const value = record[key] as Settings[K];
    if (ALLOWED[key].includes(value)) out[key] = value;
  };
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) take(key);
  return out;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export class SettingsStore {
  private readonly values: Settings;
  private readonly listeners = new Set<(key: keyof Settings) => void>();

  constructor(private readonly storage: Storage | null) {
    let raw: string | null = null;
    try {
      raw = storage?.getItem(SETTINGS_KEY) ?? null;
    } catch {
      // Storage blocked by the browser: defaults, session only.
    }
    this.values = parseSettings(raw);
  }

  get<K extends keyof Settings>(key: K): Settings[K] {
    return this.values[key];
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (this.values[key] === value) return;
    this.values[key] = value;
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.values));
    } catch {
      // Storage full or blocked: the choice still applies to this session.
    }
    for (const fn of this.listeners) fn(key);
  }

  onChange(fn: (key: keyof Settings) => void): void {
    this.listeners.add(fn);
  }
}

/** `localStorage`, or null where the browser refuses access to it. */
export function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
