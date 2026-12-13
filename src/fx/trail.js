// A glowing ribbon left behind a fast mover (XLR8's blue speed trail). The ribbon is a strip of quads between
// a low and a high point sampled along the recent path; it fades out along its length and as it ages.
import * as THREE from 'three';

export class SpeedTrail {
  constructor(scene, { color = 0x3aa8ff, points = 48, life = 0.45, low = 0.35, high = 1.45 } = {}) {
    this.n = points; this.life = life; this.low = low; this.high = high;
    this.hist = []; // { x, y, z, t }
    this.t = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(points * 2 * 3);
    this.alpha = new Float32Array(points * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < points - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    const c = new THREE.Color(color);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Vector3(c.r, c.g, c.b) } },
      vertexShader: `attribute float aAlpha; varying float vA; varying float vH;
        void main(){ vA = aAlpha; vH = float(gl_VertexID % 2); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; varying float vH;
        void main(){ float edge = sin(vH * 3.14159); // soft top and bottom edges
          vec3 col = mix(uColor, vec3(0.85, 0.95, 1.0), edge * 0.55);
          gl_FragColor = vec4(col * 2.2, vA * edge * 0.85); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Call every frame with the mover's ground position; `on` = whether it's fast enough to leave a trail. */
  update(dt, p, on = true) {
    this.t += dt;
    if (on) this.hist.unshift({ x: p.x, y: p.y, z: p.z, t: this.t });
    while (this.hist.length > this.n || (this.hist.length && this.t - this.hist[this.hist.length - 1].t > this.life)) this.hist.pop();
    const h = this.hist, n = h.length;
    this.mesh.visible = n > 1;
    if (n < 2) return;
    for (let i = 0; i < this.n; i++) {
      const s = h[Math.min(i, n - 1)], age = (this.t - s.t) / this.life;
      const k = i < n ? Math.max(0, 1 - age) * (1 - i / n) : 0;
      // the ribbon narrows towards its tail
      const lo = this.low + (1 - k) * 0.35, hi = this.high - (1 - k) * 0.45;
      this.pos.set([s.x, s.y + lo, s.z, s.x, s.y + hi, s.z], i * 6);
      this.alpha[i * 2] = k; this.alpha[i * 2 + 1] = k;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
