import type { Chapter } from './contract';
import { CHAPTER_STARTS, SPAWNS } from './routeData';

/** Names and moods, in driving order; distances come with the baked route. */
const MOODS: readonly Pick<Chapter, 'id' | 'name' | 'mist' | 'exposure'>[] = [
  { id: 'palmas', name: 'Potrero de las palmas', mist: 0.15, exposure: 0.35 },
  { id: 'quebrada', name: 'La quebrada', mist: 0.30, exposure: 0.10 },
  { id: 'subida', name: 'Subida pedregosa', mist: 0.20, exposure: 0.55 },
  { id: 'niebla', name: 'Bosque de niebla', mist: 0.90, exposure: 0.05 },
  { id: 'filo', name: 'Filo de los vientos', mist: 0.25, exposure: 1.00 },
  { id: 'paramo', name: 'Páramo de frailejones', mist: 0.50, exposure: 0.85 },
  { id: 'bajada', name: 'Bajada de barro', mist: 0.60, exposure: 0.30 },
  { id: 'rio', name: 'Río Quindío', mist: 0.20, exposure: 0.40 },
];

export const CHAPTERS: readonly Chapter[] = MOODS.map((m, i) => ({ ...m, start: CHAPTER_STARTS[i], spawns: SPAWNS[i] }));

/** Index of the chapter at `s` metres along the lap. */
export function chapterAt(s: number): number {
  let i = CHAPTERS.length - 1;
  while (i > 0 && CHAPTERS[i].start > s) i--;
  return i;
}
