import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

// Level-of-detail helpers. Poly Haven scans are very dense (a fallen trunk is ~100k triangles), so props get
// simplified copies built at load time with meshoptimizer; UV seams are preserved by the simplifier.
export const lodReady = MeshoptSimplifier.ready;

const cache = new Map();
/** Simplified copy of `geo` keeping roughly `ratio` of its triangles (shares the vertex buffers). */
export function simplify(geo, ratio, error = 0.03) {
  const key = geo.uuid + ':' + ratio + ':' + error;
  if (cache.has(key)) return cache.get(key);
  const pa = geo.attributes.position;
  let pos;
  if (pa.isInterleavedBufferAttribute || pa.itemSize !== 3 || !(pa.array instanceof Float32Array)) {
    pos = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) { pos[i * 3] = pa.getX(i); pos[i * 3 + 1] = pa.getY(i); pos[i * 3 + 2] = pa.getZ(i); }
  } else pos = pa.array;
  const idx = geo.index ? new Uint32Array(geo.index.array) : Uint32Array.from({ length: pa.count }, (_, i) => i);
  const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
  let out = idx;
  if (target < idx.length) [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, error);
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(new THREE.BufferAttribute(pa.count < 65536 ? new Uint16Array(out) : out, 1));
  g.boundingBox = geo.boundingBox; g.boundingSphere = geo.boundingSphere;
  if (!g.boundingSphere) g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

/** Replace every mesh's geometry under `root` with a simplified version (for single placed props). */
export function simplifyObject(root, ratio, error = 0.03) {
  root.traverse((o) => { if (o.isMesh) o.geometry = simplify(o.geometry, ratio, error); });
  return root;
}

/** Merge all static meshes under `root` into one mesh per material (draw-call reduction for built props). */
export function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  const remove = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.userData.keep) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    const key = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
    if (!groups.has(key)) groups.set(key, { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, geos: [] });
    groups.get(key).geos.push(g);
    remove.push(o);
  });
  for (const o of remove) o.parent.remove(o);
  for (const { mat, cast, recv, geos } of groups.values()) {
    const m = new THREE.Mesh(mergeGeos(geos), mat);
    m.castShadow = cast; m.receiveShadow = recv;
    root.add(m);
  }
  return root;
}

function mergeGeos(geos) {
  const n = geos.reduce((a, g) => a + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const [k, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const arr = new Float32Array(n * size); let o = 0;
    for (const g of geos) { const a = g.attributes[k]; for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) arr[o++] = a.getComponent(i, c); }
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  out.computeBoundingSphere();
  return out;
}
