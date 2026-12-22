// Soft contact shadows: a dark patch under everyone's feet, so nobody seems to hover where the sun doesn't reach.
import * as THREE from 'three';

const _m = new THREE.Matrix4();
export class Blobs {
  constructor(max = 100) {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), m = this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertexShader: 'attribute float aK; varying vec2 vP; varying float vK; void main() { vP = position.xz; vK = aK; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vP; varying float vK; void main() { float d = dot(vP, vP); if (d > 1.0) discard; float a = (1.0 - d); gl_FragColor = vec4(0.012, 0.014, 0.022, a * a * vK); }',
    }), max);
    this.k = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); this.k.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aK', this.k); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.renderOrder = 1; m.name = 'blobs'; m.count = 0; this.max = max; this.n = 0;
  }
  begin() { this.n = 0; }
  /** An oval w × l metres (half sizes), k = how dark. */
  add(x, y, z, w, l, yaw, k) { if (this.n >= this.max || k < .02) return; const s = Math.sin(yaw), c = Math.cos(yaw); _m.set(c * w, 0, s * l, x, 0, 1, 0, y + .012, -s * w, 0, c * l, z, 0, 0, 0, 1); this.mesh.setMatrixAt(this.n, _m); this.k.array[this.n++] = k; }
  end() { const m = this.mesh; m.count = this.n; if (!this.n) return; m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, this.n * 16); m.instanceMatrix.needsUpdate = true; this.k.clearUpdateRanges(); this.k.addUpdateRange(0, this.n); this.k.needsUpdate = true; }
}
