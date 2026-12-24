import * as THREE from 'three';

/** Compiles the shaders of `group`, and asks for what the renderer wants to know before a first use: in a picture it would have to wait for that. */
export async function compileAhead(renderer: THREE.WebGLRenderer, group: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
  await renderer.compileAsync(group, camera, scene);
  group.traverse(({ material }: THREE.Object3D & { material?: THREE.Material }) => {
    const { currentProgram } = (material ? renderer.properties.get(material) : {}) as { currentProgram?: THREE.WebGLProgram };
    currentProgram?.getUniforms();
    currentProgram?.getAttributes();
  });
}
