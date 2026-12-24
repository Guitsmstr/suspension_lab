import type { GrassReach } from '../cocora/grass';
import { DRAWN } from './drawOrder';

/** The drive looks further ahead: blades thin out over a long way, and only then tufts take their place. */
export const DRIVE_GRASS = (reduced: boolean): GrassReach => ({
  blades: { name: 'drive-grass', cell: reduced ? 0.40 : 0.245, block: 12, reach: reduced ? 28 : 42, whole: reduced ? 6 : 7.5, bands: reduced ? [0, 14] : [0, 12, 22], blades: reduced ? 5 : 7, order: DRAWN.grass },
  tufts: { name: 'drive-tufts', cell: reduced ? 1.7 : 0.78, block: 10, reach: reduced ? 45 : 74, whole: 1e6, bands: [0], blades: 1, order: DRAWN.tufts },
  from: reduced ? [12, 26] : [20, 40], gain: 1.24, slopes: true,
});
