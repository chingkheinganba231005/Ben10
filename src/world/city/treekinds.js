// The city's kinds of trees: how each is made for close up; the far ones are pictures (tools/city/impostors.html).
import * as THREE from 'three';

export const KINDS = [
  { name: 'plane', glb: 'tree4', h: 8.6 }, { name: 'maple', glb: 'tree6', h: 8.2 },
  { name: 'oak', ez: { preset: 'Oak Large', seed: 7, scale: 0.122 } }, { name: 'ash', ez: { preset: 'Ash Large', seed: 8, scale: 0.135 } },
  { name: 'aspen', ez: { preset: 'Aspen Medium', seed: 5, scale: 0.19 } }, { name: 'pineL', ez: { preset: 'Pine Large', seed: 1201, scale: 0.25 } },
  { name: 'pineM', ez: { preset: 'Pine Medium', seed: 77, scale: 0.27 } }, { name: 'bush', ez: { preset: 'Bush 1', seed: 4, scale: 0.085 } },
];

/** Height and width in metres that a picture of each kind covers at scale 1 (printed by tools/city/impostors.cjs). */
export const SIZE = [8.858, 8.446, 12.58, 12.355, 13.379, 17.625, 14.264, 3.61];

/** One of the uploaded street trees, standing on y = 0 around its trunk, h metres tall. */
export function streetTree(scene, prefix, h) {
  scene.updateMatrixWorld(true); const grp = new THREE.Group();
  scene.traverse((m) => {
    if (!m.isMesh || !m.name.startsWith(prefix)) return;
    const o = new THREE.Mesh(m.geometry, m.material); m.matrixWorld.decompose(o.position, o.quaternion, o.scale);
    if (/leaves/.test(m.material.name)) { m.material.transparent = false; m.material.alphaTest = 0.5; m.material.side = THREE.DoubleSide; m.material.depthWrite = true; }
    grp.add(o);
  });
  const b = new THREE.Box3().setFromObject(grp, true), k = h / (b.max.y - b.min.y), wrap = new THREE.Group();
  grp.scale.setScalar(k); grp.position.set(-(b.min.x + b.max.x) / 2 * k, -b.min.y * k, -(b.min.z + b.max.z) / 2 * k); wrap.add(grp); wrap.updateMatrixWorld(true); return wrap;
}

/** Trunk radius in metres at scale 1 (0 = no trunk to bump into). */
export const TRUNK = [.19, .19, .40, .38, .22, .34, .27, 0];
