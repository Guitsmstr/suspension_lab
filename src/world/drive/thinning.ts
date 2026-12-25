import * as THREE from 'three';

/**
 * One shape for every distance. A plant keeps all its leaves close by; further
 * off they narrow away one by one while the others widen, so it never changes
 * into another shape. Each leaf has a rank in (0, 1): the lowest stay longest,
 * and rank 0 is wood or a dense core that never goes. Beyond a distance the
 * same vertices are joined by fewer triangles: about a pixel moves.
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

/** Triangles of a plant, three numbers each, and the rank of each triangle. */
interface Run { readonly index: readonly number[]; readonly ranks: readonly number[] }
export interface Runs { readonly fine: Run; readonly coarse: Run; /** What throws a shadow: wood and every other leaf, coarsely. */ readonly shade: Run }
export const runsOf = (g: THREE.BufferGeometry): Runs | undefined => g.userData.runs as Runs | undefined;

/**
 * Puts the wood first and then the leaves, from the outside of the crown to
 * its middle: what is drawn first hides the rest, which then costs little. A
 * leaf stays in one piece, or its corners would be worked out more than once.
 */
export function inOrder(g: THREE.BufferGeometry, fine: readonly number[], coarse: readonly number[], rank: (vertex: number) => number, casts: (vertex: number) => boolean): THREE.BufferGeometry {
  g.computeBoundingBox();
  const pos = g.getAttribute('position'), box = g.boundingBox!, middle = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.01, 0.01, 0.01)), p = new THREE.Vector3();
  const leaf = pieces(fine, pos.count), most = new Float64Array(pos.count);
  for (let v = 0; v < pos.count; v++) most[leaf(v)] = Math.max(most[leaf(v)], p.fromBufferAttribute(pos, v).sub(middle).divide(size).length());
  const out = (v: number): number => rank(v) === 0 ? Infinity : most[leaf(v)];
  const run = (index: readonly number[], keep: (vertex: number) => boolean): Run => {
    const list = Array.from({ length: index.length / 3 }, (_, t) => t * 3).filter((t) => keep(index[t])).sort((a, b) => out(index[b]) - out(index[a]) || a - b);
    return { index: list.flatMap((t) => [index[t], index[t + 1], index[t + 2]]), ranks: list.map((t) => rank(index[t])) };
  };
  const runs: Runs = { fine: run(fine, () => true), coarse: run(coarse, () => true), shade: run(coarse, (v) => casts(v) && rank(v) < 0.5) };
  g.setIndex([...runs.fine.index]);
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
  return inOrder(g.clone(), index, coarse, () => 0, () => true);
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
  return inOrder(g, index, index, (v) => thin[v * 4 + 3], (v) => casting.has(v));
}

/** The shape as it is sent from `away` metres on: the same vertices, without the triangles of leaves that are gone; none go when `whole` is zero. Behind them lie those for the shadow pass, from `shade` on. */
export function fromAfar(g: THREE.BufferGeometry, away: number, whole: number, coarse: number): THREE.BufferGeometry {
  const far = new THREE.BufferGeometry().setIndex(g.index), runs = runsOf(g);
  for (const [name, attribute] of Object.entries(g.attributes)) far.setAttribute(name, attribute);
  far.boundingSphere = g.boundingSphere;
  if (runs) {
    const { index, ranks } = away < coarse ? runs.fine : runs.coarse, most = whole ? kept(away, whole) * (1 + SOFT) : Infinity, sent = index.filter((_, k) => ranks[Math.floor(k / 3)] < most);
    far.setIndex([...sent, ...runs.shade.index]);
    far.setDrawRange(0, sent.length);
    far.userData.shade = [sent.length, runs.shade.index.length];
  }
  return far;
}
