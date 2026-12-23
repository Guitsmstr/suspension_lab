/** Sun and wind of the valley as plain numbers, for everything that also runs without three.js. */

const FROM_ZENITH = (90 - 31) * (Math.PI / 180), AZIMUTH = 70 * (Math.PI / 180);

/** Way to the sun: ahead and to the right of the trial's trail, low enough to rake the hills. */
export const SUN_WAY = {
  x: Math.sin(FROM_ZENITH) * Math.sin(AZIMUTH), y: Math.cos(FROM_ZENITH), z: Math.sin(FROM_ZENITH) * Math.cos(AZIMUTH),
} as const;

/** Wind direction (x, z): across the trail and up the valley. */
export const WIND = [-0.78, 0.62] as const;
