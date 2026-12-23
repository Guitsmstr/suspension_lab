import * as THREE from 'three';
import type { Solid } from '../../vehicle/solidContacts';
import { FenceView } from '../cocora/fence';
import { cocoraTexture } from '../cocora/textures';
import type { SolidStore } from '../solids';
import { SPAN, SPANS, SPAN_POSTS, fenceSpan, postSolids, type DrivePost } from './fences';
import type { DriveTerrain } from './terrain';

/** Spans kept behind the car and ahead of it. */
const BEHIND = 3, AHEAD = 5, KEPT = BEHIND + 1 + AHEAD;
/** Wires thin out from this distance on [m]. */
const FINE = 9;

interface Span { readonly posts: readonly DrivePost[]; readonly solids: readonly Solid[] }

/** The fences around the car: drawn in two calls, and solid until a post gives way. */
export class FencesView {
  readonly group = new THREE.Group();
  private view: FenceView | null = null;
  private readonly spans = new Map<number, Span>();
  private shown: Solid[] = [];
  private stale = false;

  constructor(private readonly terrain: DriveTerrain, private readonly store: SolidStore) {
    this.group.name = 'drive-fences';
  }

  /** Changes how they are drawn; what stands where stays. */
  setLevel(reduced: boolean): void {
    this.dispose();
    const view = this.view = new FenceView(KEPT * SPAN_POSTS * 2, !reduced), material = view.wire.material as THREE.LineBasicMaterial, wood = view.posts.material as THREE.MeshStandardMaterial;
    wood.map = cocoraTexture('bark_c');
    wood.color.setHex(0x9a948a);
    // A line is a pixel wide however far it is: beyond that it gives up strength instead.
    material.transparent = true;
    material.depthWrite = false;
    material.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying float vFar;\nvoid main() {').replace('#include <fog_vertex>', '#include <fog_vertex>\nvFar = gl_Position.w;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vFar;\nvoid main() {').replace('#include <opaque_fragment>', `diffuseColor.a = min(1., ${FINE}. / vFar) * smoothstep(${(AHEAD - 1) * SPAN}., 90., vFar);\n#include <opaque_fragment>`);
    };
    this.group.add(view.posts, view.wire);
    this.stale = true;
  }

  /** Puts up the spans around metre `s` of the lap, one per call unless `all` are wanted, and takes down those left behind. */
  stream(s: number, all = false): void {
    const here = Math.floor(s / SPAN);
    for (let k = 0; k < KEPT; k++) {
      const d = k <= AHEAD ? k : AHEAD - k, span = (here + d + SPANS) % SPANS;
      if (this.spans.has(span)) continue;
      const posts = fenceSpan(this.terrain, span);
      this.spans.set(span, { posts, solids: this.store.add(`fence-${span}`, postSolids(posts)) });
      this.stale = true;
      if (!all) break;
    }
    if (this.spans.size > KEPT) this.spans.forEach((_, span) => {
      const d = (span - here + SPANS * 1.5) % SPANS - SPANS / 2;
      if (d >= -BEHIND && d <= AHEAD) return;
      this.spans.delete(span);
      this.store.remove(`fence-${span}`);
      this.stale = true;
    });
  }

  /** Per frame: posts that were hit fall. */
  update(dt: number, anchor: THREE.Vector3): void {
    if (this.view === null) return;
    if (this.stale) this.gather(this.view, anchor);
    if (this.shown.length > 0) this.view.update(dt, this.shown, this.store.version);
  }

  /** Lines up the posts of all spans; neighbours by number are joined by wire. */
  private gather(view: FenceView, anchor: THREE.Vector3): void {
    this.stale = false;
    const all = [...this.spans.values()].flatMap(({ posts, solids }) => posts.map((post, i) => ({ post, solid: solids[i] }))).sort((a, b) => a.post.number - b.post.number);
    this.shown = all.map(({ solid }) => solid);
    view.show(all.map(({ post }, i) => ({ ...post, joined: i > 0 && all[i - 1].post.number === post.number - 1 })), this.shown, anchor);
    this.group.visible = all.length > 0;
  }

  dispose(): void {
    if (this.view === null) return;
    for (const { geometry, material } of [this.view.posts, this.view.wire]) {
      geometry.dispose();
      (material as THREE.Material).dispose();
    }
    this.view.posts.dispose();
    this.view = null;
    this.group.clear();
  }
}
