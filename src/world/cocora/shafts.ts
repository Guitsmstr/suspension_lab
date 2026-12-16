import * as THREE from 'three';

/** Two stationary, feathered sun streaks; no offscreen pass or frame updates. */
export function buildCocoraShafts(sun: THREE.Vector3): THREE.Mesh {
  const position: number[] = [], rgba: number[] = [], indices: number[] = [];
  const across = new THREE.Vector3(sun.z, 0, -sun.x).normalize();
  for (const [x, z, width] of [[-9, -64, 2.6], [5, -49, 3.3]]) {
    const base = position.length / 3;
    for (const [distance, spread, opacity] of [[0, 1, 0], [9, 0.75, 0.12], [28, 0.42, 0.09], [44, 0.23, 0]]) {
      for (const u of [-1, 0, 1]) {
        position.push(x + sun.x * distance + across.x * u * width * spread, 1.4 + sun.y * distance,
          z + sun.z * distance + across.z * u * width * spread);
        rgba.push(0.99, 0.9, 0.67, u === 0 ? opacity : 0);
      }
    }
    for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) {
      const a = base + j * 3 + i;
      indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4))
    .setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'cocora-sun-shafts';
  return mesh;
}
