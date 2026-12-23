import { buildFarStream, buildReach, COLUMNS as WATER_COLUMNS, FAR_COLUMNS, farRows, ROWS as WATER_ROWS, WATER_WORDS } from './brook';
import { buildTile, SIDE, WORDS } from './groundGrid';
import { buildRelief, RELIEF } from './relief';
import { DriveTerrain } from './terrain';
import { streams } from './water';
import { buildLength, buildPiece, buildPieceMap, COLUMNS, LENGTH_ROWS, MAP_ACROSS, MAP_ALONG, RIBBON, RIBBON_WORDS, ROWS } from './trailStrip';
import { buildPlants, buildShade, castersNear, PLANT_TEXELS, SHADE_TEXELS } from './windowBlocks';
import { buildGroves, buildSingles, CARD_WORDS, MOST_GROVES, MOST_PALMS, MOST_SINGLES } from './woods';

/**
 * Work that builds a piece of the drive from its number alone, so it can run
 * on any thread and gives the same bytes everywhere.
 */
export const JOBS = {
  tile: [SIDE * SIDE * WORDS * 4, 8],
  piece: [(ROWS + 1) * (COLUMNS + 1) * WORDS * 4, MAP_ALONG * MAP_ACROSS * 4, MAP_ALONG * MAP_ACROSS * 4],
  length: [(LENGTH_ROWS + 1) * RIBBON * RIBBON_WORDS * 4],
  plants: [PLANT_TEXELS * PLANT_TEXELS * 16],
  shade: [SHADE_TEXELS * SHADE_TEXELS * 4],
  singles: [MOST_SINGLES * CARD_WORDS * 4, 4],
  palms: [MOST_PALMS * CARD_WORDS * 4, 4],
  reach: [(WATER_ROWS + 1) * (WATER_COLUMNS + 1) * WATER_WORDS * 4],
  stream: [streams.reduce((most, _, id) => Math.max(most, farRows(id) + 1), 0) * (FAR_COLUMNS + 1) * WATER_WORDS * 4],
  groves: [MOST_GROVES * CARD_WORDS * 4, 4],
  relief: [RELIEF * RELIEF * 2],
} as const satisfies Record<string, readonly number[]>;
export type JobKind = keyof typeof JOBS;

export interface Job {
  kind: JobKind;
  a: number;
  b: number;
  c: number;
  /** One buffer for each size in `JOBS`; they travel to the worker and back. */
  buffers: ArrayBuffer[];
}

export class JobRunner {
  private readonly terrain = new DriveTerrain();

  run({ kind, a, b, c, buffers }: Job): void {
    const { terrain } = this;
    if (kind === 'tile') buildTile(terrain, a, b, c, new Uint32Array(buffers[0]), new Float32Array(buffers[1]));
    else if (kind === 'piece') {
      buildPiece(terrain, a, new Uint32Array(buffers[0]));
      buildPieceMap(terrain, a, new Uint32Array(buffers[1]), new Uint32Array(buffers[2]));
    } else if (kind === 'length') buildLength(terrain, a, new Uint32Array(buffers[0]));
    else if (kind === 'plants') buildPlants(terrain, a, b, new Float32Array(buffers[0]));
    else if (kind === 'shade') buildShade(terrain, a, b, new Uint8Array(buffers[0]));
    else if (kind === 'reach') buildReach(terrain, a, (x, z) => castersNear(terrain, x, z), new Float32Array(buffers[0]));
    else if (kind === 'relief') buildRelief(new Uint16Array(buffers[0]));
    else if (kind === 'stream') buildFarStream(terrain, a, new Float32Array(buffers[0]));
    else {
      const out = new Float32Array(buffers[0]);
      new Uint32Array(buffers[1])[0] = kind === 'groves' ? buildGroves(a, b, out) : buildSingles(terrain, a, b, out, kind === 'palms');
    }
  }
}
