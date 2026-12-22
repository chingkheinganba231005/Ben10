// Evening lights: a soft glow at every street lamp (one instanced draw, turned to the camera in the shader). The light
// they throw on the ground, walls, cars and people is baked into the shade map (shade.js, alpha channel).
import * as THREE from 'three';

const HEAD = { lamp: [6.6, 1.72, 9.5, 1, .95], lampPark: [3.62, 0, 6.6, .85, .8] }; // height, reach, pool radius, strength, glow size
const V = new THREE.Vector3(), M = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Lamps {
  constructor(props, shade, extra = []) {
    this.shade = shade; this.list = []; this.on = 0;
    for (const o of props.list) { const H = HEAD[o.type]; if (!H) continue; const s = Math.sin(o.rot), c = Math.cos(o.rot), k = o.s; this.list.push({ o, x: o.x + s * H[1] * k, y: o.y + H[0] * k, z: o.z + c * H[1] * k, h: H[0] * k, r: H[2], k: H[3], size: H[4], lit: true }); }
    for (const l of extra) this.list.push({ o: l, lit: true, ...l }); // lamps that aren't props (on the jetty)
    const g = new THREE.PlaneGeometry(2, 2), m = this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: { uOn: { value: 0 } },
      vertexShader: 'varying vec2 vP; varying float vK; void main() { vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(instanceMatrix[0].xyz), d = -c.z; s *= 1.0 + d * 0.012; vP = position.xy; vK = 1.0 / (1.0 + d * 0.006); c.xyz *= 1.0 - min(0.35, d * 0.5) / max(length(c.xyz), 0.01); gl_Position = projectionMatrix * (c + vec4(position.xy * s, 0.0, 0.0)); }',
      fragmentShader: 'uniform float uOn; varying vec2 vP; varying float vK; void main() { float r = length(vP); if (r > 1.0) discard; float q = 1.0 - r; vec3 col = vec3(1.0, 0.60, 0.26) * q * q * 0.55 + vec3(2.6, 2.0, 1.25) * smoothstep(0.30, 0.10, r); gl_FragColor = vec4(col * uOn * vK, 1.0); }',
    });
    this.mesh = new THREE.InstancedMesh(g, m, Math.max(1, this.list.length)); this.mesh.name = 'lamp-glow'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 5;
    this.list.forEach((l, i) => this.mesh.setMatrixAt(i, M.makeScale(l.size, l.size, l.size).setPosition(V.set(l.x, l.y, l.z))));
  }
  /** Pools of light on the ground; again after every bake of the sun. */
  bake() { this.shade.lamps(this.list.filter((l) => l.lit), 1); }
  /** k: 0 = off, 1 = evening. */
  set(k) { this.on = k; this.mat.uniforms.uOn.value = k; this.mesh.visible = k > 0; this.shade.lampLight(k); }
  /** A lamp that was knocked over, or shorted, goes out. */
  update() {
    if (!this.on || (this._n = (this._n || 0) + 1) % 10) return; for (let i = 0; i < this.list.length; i++) { const l = this.list[i], lit = !(l.o.gone || l.o.loose || l.o.broken || l.o.dark); if (lit === l.lit) continue; l.lit = lit; this.shade.lamps([l], lit ? 1 : -1); this.mesh.setMatrixAt(i, lit ? M.makeScale(l.size, l.size, l.size).setPosition(V.set(l.x, l.y, l.z)) : ZERO); this.mesh.instanceMatrix.needsUpdate = true; }
  }
}
