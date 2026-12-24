import * as THREE from 'three';
import { breathe } from '../cocora/air';
import type { SolidStore } from '../solids';
import { CHAPTERS } from './chapters';
import { landmarkMaterial } from './landmarkMaterial';
import { LANDMARKS, landmarkSolids, type Landmark } from './landmarks';
import { BOARDS, landmarkShape } from './landmarkShapes';

/** Landmarks are put up from here on and taken down a little further [m]: at that distance haze and size hide it. */
const SHOWN = 720, DROPPED = 860;
/** Small ones are not drawn beyond this [m]. */
const SMALL: Partial<Record<Landmark['kind'], number>> = { sign: 170, shrine: 170, bridge: 260, herd: 420, cross: 520, portal: 420 };
/** Solid from here on, and until here [m]. */
const SOLID = 150, SOFT = 190;

/** The writing on the boards, one row each: the chapters, then the gateway. */
function writing(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const W = 768, H = 288, rows = CHAPTERS.length + 1, canvas = document.createElement('canvas'), c = canvas.getContext('2d')!;
  canvas.width = W * 3;
  canvas.height = H * Math.ceil(rows / 3);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const line = (text: string, x: number, y: number, size: number, color: string): void => {
    c.fillStyle = color;
    do c.font = `700 ${size}px Georgia, 'Times New Roman', serif`; while (c.measureText(text).width > W * 0.88 && --size > 20);
    c.fillText(text, x, y);
  };
  for (let k = 0; k < rows; k++) {
    const x = (k % 3 + 0.5) * W, y = Math.floor(k / 3) * H, chapter = CHAPTERS[k];
    c.fillStyle = chapter ? '#24452f' : '#4a3222';
    c.fillRect(x - W / 2, y, W, H);
    c.strokeStyle = '#d9cfae';
    c.lineWidth = 5;
    c.strokeRect(x - W / 2 + 16, y + 16, W - 32, H - 32);
    if (chapter) {
      line(`TRAMO ${k + 1}  ·  KM ${Math.floor(chapter.start / 1000)}`, x, y + H * 0.29, 44, '#d9b45c');
      line(chapter.name, x, y + H * 0.62, 88, '#f1ead2');
    } else {
      line('PASEO DEL COCORA', x, y + H * 0.40, 92, '#f1ead2');
      line('28 km de palma, niebla y páramo', x, y + H * 0.73, 44, '#d9b45c');
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The face of a board, with its own row of the writing. */
function board({ kind, tone }: Landmark): THREE.BufferGeometry | null {
  if (kind !== 'sign' && kind !== 'portal') return null;
  const { w, h, y, z } = BOARDS[kind], g = new THREE.PlaneGeometry(2 * w, 2 * h).translate(0, y, z), uv = g.getAttribute('uv'), k = kind === 'portal' ? CHAPTERS.length : tone, lines = Math.ceil((CHAPTERS.length + 1) / 3);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (k % 3 + uv.getX(i)) / 3, 1 - (Math.floor(k / 3) + 1 - uv.getY(i)) / lines);
  return g;
}

/** What people have left along the drive: drawn from afar, solid when near. */
export class LandmarksView {
  readonly group = new THREE.Group();
  private readonly shown: (THREE.Mesh | null)[] = LANDMARKS.map(() => null);
  private readonly solid = LANDMARKS.map(() => false);
  private readonly material = landmarkMaterial();
  private readonly text = breathe(new THREE.MeshStandardMaterial({ map: writing(), roughness: 0.8 }));
  private shadow = true;

  constructor(private readonly store: SolidStore) {
    this.group.name = 'drive-landmarks';
    // Unseen, so that both shaders are ready before the first landmark comes near.
    for (const material of [this.material, this.text]) {
      const sample = new THREE.Mesh(new THREE.BufferGeometry(), material);
      sample.visible = false;
      this.group.add(sample);
    }
  }

  setLevel(reduced: boolean): void {
    this.shadow = !reduced;
    for (const mesh of this.shown) if (mesh) mesh.castShadow = this.shadow;
  }

  /** Puts up what comes near (x, z), one per call unless `all` are wanted, and takes down what is left behind. */
  stream(x: number, z: number, all = false): void {
    let due = true;
    for (let i = 0; i < LANDMARKS.length; i++) {
      const m = LANDMARKS[i], d = Math.hypot(m.x - x, m.z - z), mesh = this.shown[i];
      if (!this.solid[i] && d < SOLID) this.store.add(`landmark-${i}`, landmarkSolids(m));
      else if (this.solid[i] && d > SOFT) this.store.remove(`landmark-${i}`);
      this.solid[i] = d < (this.solid[i] ? SOFT : SOLID);
      if (mesh) mesh.visible = d < (SMALL[m.kind] ?? DROPPED);
      if (!mesh && d < SHOWN && due) {
        this.shown[i] = this.raise(m);
        due = all;
      } else if (mesh && d > DROPPED) {
        this.fell(mesh);
        this.shown[i] = null;
      }
    }
  }

  private raise(m: Landmark): THREE.Mesh {
    const mesh = new THREE.Mesh(landmarkShape(m), this.material), words = board(m);
    mesh.name = m.kind;
    mesh.position.set(m.x, m.y, m.z);
    mesh.rotation.y = m.yaw;
    mesh.castShadow = this.shadow;
    mesh.receiveShadow = true;
    if (words) {
      const face = new THREE.Mesh(words, this.text);
      face.receiveShadow = true;
      mesh.add(face);
    }
    this.group.add(mesh);
    return mesh;
  }

  private fell(mesh: THREE.Mesh): void {
    mesh.traverse((o) => { if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose(); });
    mesh.removeFromParent();
  }

  dispose(): void {
    for (const mesh of this.shown) if (mesh) this.fell(mesh);
    this.shown.fill(null);
    this.material.dispose();
    this.text.map?.dispose();
    this.text.dispose();
  }
}
