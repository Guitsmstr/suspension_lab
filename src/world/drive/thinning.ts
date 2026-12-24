import * as THREE from 'three';

/**
 * One shape for every distance. A plant keeps all its leaves close by; further
 * off they narrow away one by one while the others widen, so it never changes
 * into another shape. Each leaf has a rank in (0, 1): the lowest stay longest,
 * and rank 0 is wood or a dense core that never goes. Triangles lie in order of
 * rank, so far plants are the first part of the same index. Beyond a distance
 * the same vertices are joined by fewer triangles: about a pixel moves.
 */

/** Range of ranks that are part way gone at any distance. */
const SOFT = 0.16;
/** Share of the leaves still there `away` metres off, of a plant that has them all up to `whole`. */
const kept = (away: number, whole: number): number => Math.min(1, whole / away);

/** Vertex stage, after `transformed`: `thin` is the way from the rib or middle of a leaf, and its rank; `thinOut` is `whole` and how much the rest widen. */
export const THIN_GLSL = /* glsl */`
  float keep = min(1., thinOut.x / max(lodFar, .01)), held = clamp((keep * ${(1 + SOFT).toFixed(2)} - thin.w) / ${SOFT}, 0., 1.);
  // Nothing more to work out for a leaf that is gone.
  if (held <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  if (thin.w > 0.) transformed += thin.xyz * (held * pow(keep, -thinOut.y) - 1.);`;

/** Any run of leaves in the order they grow loses them evenly; the step keeps clear of the golden turn between leaves, or one side would go first. */
export const rankOf = (leaf: number): number => 0.004 + 0.992 * ((leaf * 0.5698402910) % 1);

/** One part of the index of a plant: where it starts, and the rank of each triangle. */
interface Run { readonly start: number; readonly ranks: readonly number[] }
export interface Runs { readonly fine: Run; readonly coarse: Run; /** What throws a shadow: start and count. */ readonly shade: readonly [number, number] }
export const runsOf = (g: THREE.BufferGeometry): Runs | undefined => g.userData.runs as Runs | undefined;

/**
 * Puts the triangles in order. Behind them lie those for the shadow pass, which
 * needs only wood and every other leaf, coarsely, and then all the coarse ones.
 */
export function orderByRank(g: THREE.BufferGeometry, fine: readonly number[], coarse: readonly number[], rank: (vertex: number) => number, casts: (vertex: number) => boolean): THREE.BufferGeometry {
  const sorted = (index: readonly number[]): number[] => Array.from({ length: index.length / 3 }, (_, t) => t).sort((a, b) => rank(index[a * 3]) - rank(index[b * 3]) || a - b);
  const corners = (index: readonly number[], list: readonly number[]): number[] => list.flatMap((t) => [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]]);
  const near = sorted(fine), far = sorted(coarse), shade = far.filter((t) => casts(coarse[t * 3]) && rank(coarse[t * 3]) < 0.5);
  g.setIndex([...corners(fine, near), ...corners(coarse, shade), ...corners(coarse, far)]);
  g.setDrawRange(0, near.length * 3);
  const runs: Runs = {
    fine: { start: 0, ranks: near.map((t) => rank(fine[t * 3])) }, shade: [near.length * 3, shade.length * 3],
    coarse: { start: (near.length + shade.length) * 3, ranks: far.map((t) => rank(coarse[t * 3])) },
  };
  g.userData.runs = runs;
  return g;
}

/** For each vertex, the first one of the piece it is joined to. */
function pieces(index: ArrayLike<number>, count: number): (vertex: number) => number {
  const root = Array.from({ length: count }, (_, v) => v);
  const find = (v: number): number => {
    while (root[v] !== v) v = root[v] = root[root[v]];
    return v;
  };
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) {
    const a = find(index[t]), b = find(index[t + k]);
    root[Math.max(a, b)] = Math.min(a, b);
  }
  return find;
}

/** Gives a scanned shape a second, coarser set of triangles: of each piece, one vertex to a cube with sides of `cell` metres. */
export function coarsened(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position'), index = [...g.index!.array], find = pieces(index, pos.count), first = new Map<string, number>();
  const near = Array.from({ length: pos.count }, (_, v) => {
    const key = [find(v), ...[pos.getX(v), pos.getY(v), pos.getZ(v)].map((c) => Math.round(c / cell))].join();
    return first.get(key) ?? (first.set(key, v), v);
  });
  const coarse: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [near[index[t]], near[index[t + 1]], near[index[t + 2]]];
    if (a !== b && b !== c && c !== a) coarse.push(a, b, c);
  }
  return orderByRank(g.clone(), index, coarse, () => 0, () => true);
}

/**
 * The same for a shape made elsewhere, of leaves that share no vertex. The
 * first `fixed` of them stay. With `rows`, each leaf is a strip with that many
 * vertices across and narrows to its rib, else it shrinks to its middle.
 */
export function thinned(g: THREE.BufferGeometry, fixed: number, rows = 0): THREE.BufferGeometry {
  const pos = g.getAttribute('position'), index = [...g.index!.array], find = pieces(index, pos.count);
  const leaves = new Map<number, number[]>();
  for (let v = 0; v < pos.count; v++) (leaves.get(find(v)) ?? leaves.set(find(v), []).get(find(v))!).push(v);
  const thin = new Float32Array(pos.count * 4), p = new THREE.Vector3(), rib = new THREE.Vector3();
  let n = 0;
  for (const corners of leaves.values()) {
    const rank = n < fixed ? 0 : rankOf(n);
    n++;
    if (rank === 0) continue;
    for (const [k, v] of corners.entries()) {
      const across = rows ? [corners[k - k % rows + (rows >> 1)], corners[k - k % rows + (rows - 1 >> 1)]] : corners;
      rib.set(0, 0, 0);
      for (const c of across) rib.add(p.fromBufferAttribute(pos, c));
      p.fromBufferAttribute(pos, v).addScaledVector(rib, -1 / across.length).toArray(thin, v * 4);
      thin[v * 4 + 3] = rank;
    }
  }
  g.setAttribute('thin', new THREE.BufferAttribute(thin, 4));
  const casting = new Set(index.slice(0, g.userData.shadowCount as number | undefined));
  return orderByRank(g, index, index, (v) => thin[v * 4 + 3], (v) => casting.has(v));
}

/** The shape as it is sent from `away` metres on: the same vertices, without the triangles of leaves that are gone. */
export function fromAfar(g: THREE.BufferGeometry, away: number, whole: number, coarse: number): THREE.BufferGeometry {
  const far = new THREE.BufferGeometry().setIndex(g.index), runs = runsOf(g);
  for (const [name, attribute] of Object.entries(g.attributes)) far.setAttribute(name, attribute);
  far.boundingSphere = g.boundingSphere;
  far.userData = g.userData;
  if (runs) {
    const { start, ranks } = away < coarse ? runs.fine : runs.coarse, gone = ranks.findIndex((r) => r >= kept(away, whole) * (1 + SOFT));
    far.setDrawRange(start, (gone < 0 ? ranks.length : gone) * 3);
  }
  return far;
}
