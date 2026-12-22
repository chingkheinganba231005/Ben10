import * as THREE from 'three';

// CPU-simulated, GPU-drawn particle pools. Three looks: 'fire' (additive flame licks),
// 'smoke' (soft alpha puffs), 'spark' (tiny bright embers), 'glow' (omnitrix/energy).
const VS = /* glsl */`
  attribute float aSize; attribute vec4 aColor; attribute float aRot; attribute float aSeed;
  varying vec4 vColor; varying float vRot; varying float vSeed;
  uniform float uScale; uniform float uMaxPx;
  #include <fog_pars_vertex>
  void main(){
    vColor = aColor; vRot = aRot; vSeed = aSeed;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(aSize * uScale / max(0.1, -mvPosition.z), uMaxPx); // a flame right at the lens would fill the screen many times over
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FS = {
  fire: /* glsl */`
    varying vec4 vColor; varying float vRot; varying float vSeed; uniform float uTime; uniform float uDay;
    #include <fog_pars_fragment>
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float c = cos(vRot), s = sin(vRot); uv = mat2(c,-s,s,c) * uv;
      uv.y *= 0.85;
      float d = length(uv * vec2(1.25, 1.0));
      float nn = n(uv * 5.0 + vec2(vSeed * 10.0, uTime * 3.0)) * 0.6 + n(uv * 11.0 - vec2(0.0, uTime * 5.0)) * 0.4;
      float a = smoothstep(0.5, 0.05, d + nn * 0.28);
      if (a <= 0.001) discard;
      // at night fire only adds light; in the sun it needs body: deep orange with a hot heart, covering what is behind it
      float heart = smoothstep(0.34, 0.95, a) * vColor.a; vec3 sun = mix(vec3(1.25, 0.2, 0.012), vec3(1.9, 1.0, 0.24), heart) * (0.35 + 0.65 * min(1.0, dot(vColor.rgb, vec3(0.34))));
      float body = smoothstep(0.0, 0.5, a) * min(1.0, vColor.a * 1.25);
      gl_FragColor = vec4(mix(vColor.rgb * a * vColor.a, sun * body, uDay), body * 0.9 * uDay);
      #ifdef USE_FOG
        #ifdef FOG_EXP2
          float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          float fogF = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        gl_FragColor.rgb *= 1.0 - fogF * 0.75; // light sources dim in fog but never turn into fog-coloured haze
      #endif
    }`,
  smoke: /* glsl */`
    varying vec4 vColor; varying float vRot; varying float vSeed; uniform float uTime;
    #include <fog_pars_fragment>
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float c = cos(vRot), s = sin(vRot); uv = mat2(c,-s,s,c) * uv;
      float d = length(uv);
      float nn = n(uv * 4.0 + vSeed * 7.0) * 0.5 + n(uv * 9.0 + vSeed * 3.0) * 0.5;
      float a = smoothstep(0.5, 0.0, d + nn * 0.25) * vColor.a;
      if (a <= 0.002) discard;
      gl_FragColor = vec4(vColor.rgb, a);
      #include <fog_fragment>
    }`,
  spark: /* glsl */`
    varying vec4 vColor; varying float vRot; varying float vSeed;
    #include <fog_pars_fragment>
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d); a *= a;
      gl_FragColor = vec4(vColor.rgb * a * vColor.a, 1.0);
      #ifdef USE_FOG
        #ifdef FOG_EXP2
          float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          float fogF = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        gl_FragColor.rgb *= 1.0 - fogF * 0.75; // light sources dim in fog but never turn into fog-coloured haze
      #endif
    }`,
};

export class ParticlePool {
  constructor(kind, max = 1000) {
    this.kind = kind; this.max = max; this.count = 0;
    this.p = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4); this.rot = new Float32Array(max); this.seed = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uMaxPx: { value: 400 }, uTime: { value: 0 }, uDay: { value: 0 } }]);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VS, fragmentShader: FS[kind === 'glow' ? 'spark' : kind],
      transparent: true, depthWrite: false, fog: true,
      blending: kind === 'smoke' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    if (kind === 'fire') { mat.blending = THREE.CustomBlending; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor; }
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = kind === 'smoke' ? 2 : 3;
    this.geometry = g;
  }

  /**
   * spawn({pos, vel, life, size:[a,b], color:[r,g,b], color2, alpha:[a,b], drag, buoyancy, spin, turb})
   */
  spawn(o) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({
      x: o.pos.x, y: o.pos.y, z: o.pos.z,
      vx: o.vel?.x || 0, vy: o.vel?.y || 0, vz: o.vel?.z || 0,
      age: 0, life: o.life || 1, s0: o.size?.[0] ?? 1, s1: o.size?.[1] ?? 1,
      c0: o.color || [1, 1, 1], c1: o.color2 || o.color || [1, 1, 1],
      a0: o.alpha?.[0] ?? 1, a1: o.alpha?.[1] ?? 0, drag: o.drag ?? 0.5, buoy: o.buoyancy ?? 0,
      rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * (o.spin ?? 1), turb: o.turb ?? 0, seed: Math.random(),
      grav: o.gravity ?? 0,
    });
  }

  update(dt, t, wind = { x: 0.25, z: 0.1 }) {
    this.uniforms.uTime.value = t;
    const arr = this.p;
    let n = 0;
    for (let i = 0; i < arr.length; i++) {
      const q = arr[i];
      q.age += dt;
      if (q.age >= q.life) continue;
      const k = q.age / q.life;
      const dr = Math.exp(-q.drag * dt);
      q.vx = q.vx * dr + wind.x * dt * k; q.vz = q.vz * dr + wind.z * dt * k;
      q.vy = q.vy * dr + (q.buoy - q.grav) * dt;
      if (q.turb) {
        q.vx += Math.sin(t * 3.1 + q.seed * 40 + q.y * 2) * q.turb * dt;
        q.vz += Math.cos(t * 2.7 + q.seed * 30 + q.y * 2) * q.turb * dt;
      }
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      q.rot += q.spin * dt;
      arr[n++] = q;
      const j = n - 1;
      this.pos[j * 3] = q.x; this.pos[j * 3 + 1] = q.y; this.pos[j * 3 + 2] = q.z;
      this.size[j] = q.s0 + (q.s1 - q.s0) * k;
      const a = q.a0 + (q.a1 - q.a0) * k;
      const fadeIn = Math.min(1, q.age / Math.min(0.12, q.life * 0.2));
      this.col[j * 4] = q.c0[0] + (q.c1[0] - q.c0[0]) * k;
      this.col[j * 4 + 1] = q.c0[1] + (q.c1[1] - q.c0[1]) * k;
      this.col[j * 4 + 2] = q.c0[2] + (q.c1[2] - q.c0[2]) * k;
      this.col[j * 4 + 3] = a * fadeIn;
      this.rot[j] = q.rot; this.seed[j] = q.seed;
    }
    arr.length = n;
    this.count = n;
    const g = this.geometry;
    g.setDrawRange(0, n);
    for (const name of ['position', 'aSize', 'aColor', 'aRot', 'aSeed']) {
      const at = g.attributes[name];
      at.needsUpdate = true;
      at.clearUpdateRanges?.(); at.addUpdateRange?.(0, n * at.itemSize);
    }
  }
}

export class Particles {
  constructor(scene) {
    this.fire = new ParticlePool('fire', 1600);
    this.smoke = new ParticlePool('smoke', 900);
    this.spark = new ParticlePool('spark', 1400);
    for (const p of [this.smoke, this.fire, this.spark]) scene.add(p.points);
    this.wind = { x: 0.3, z: 0.12 };
  }
  setScale(px, maxPx = 400) { for (const p of [this.fire, this.smoke, this.spark]) { p.uniforms.uScale.value = px; p.uniforms.uMaxPx.value = maxPx; } }
  update(dt, t) { this.fire.update(dt, t, this.wind); this.smoke.update(dt, t, this.wind); this.spark.update(dt, t, this.wind); }

  // ------------- presets -------------
  flame(pos, intensity = 1, spread = 0.35) {
    const r = () => (Math.random() - 0.5) * 2;
    this.fire.spawn({
      pos: { x: pos.x + r() * spread, y: pos.y + Math.random() * 0.1, z: pos.z + r() * spread },
      vel: { x: r() * 0.15, y: 1.0 + Math.random() * 1.2 * intensity, z: r() * 0.15 },
      life: 0.45 + Math.random() * 0.5, size: [0.9 * intensity, 0.25 * intensity],
      color: [2.6, 1.5, 0.55], color2: [1.4, 0.22, 0.03], alpha: [0.9, 0.0], drag: 1.2, buoyancy: 1.6, spin: 2, turb: 1.4,
    });
  }
  smokePuff(pos, intensity = 1, dark = 0.12, alpha = 0.35) {
    const r = () => (Math.random() - 0.5) * 2;
    this.smoke.spawn({
      pos: { x: pos.x + r() * 0.2, y: pos.y, z: pos.z + r() * 0.2 },
      vel: { x: r() * 0.2, y: 0.6 + Math.random() * 0.5, z: r() * 0.2 },
      life: 3.5 + Math.random() * 2.5, size: [0.6 * intensity, 3.2 * intensity],
      color: [dark, dark, dark * 1.05], color2: [dark * 1.6, dark * 1.6, dark * 1.8], alpha: [alpha, 0.0], drag: 0.4, buoyancy: 0.25, spin: 0.6, turb: 0.4,
    });
  }
  ember(pos, speed = 1) {
    const r = () => (Math.random() - 0.5) * 2;
    this.spark.spawn({
      pos: { x: pos.x + r() * 0.3, y: pos.y + 0.2, z: pos.z + r() * 0.3 },
      vel: { x: r() * 0.4 * speed, y: (1.5 + Math.random() * 2.0) * speed, z: r() * 0.4 * speed },
      life: 1.2 + Math.random() * 1.8, size: [0.06, 0.02], color: [3, 1.4, 0.4], color2: [2, 0.3, 0.05],
      alpha: [1, 0], drag: 0.8, buoyancy: 0.4, turb: 3,
    });
  }
  burst(pos, n = 40, color = [3, 1.2, 0.3], speed = 6, life = 0.9, size = 0.1, gravity = 6) {
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1), s = speed * (0.4 + Math.random() * 0.6);
      this.spark.spawn({
        pos, vel: { x: Math.sin(ph) * Math.cos(th) * s, y: Math.abs(Math.cos(ph)) * s * 0.8 + 1, z: Math.sin(ph) * Math.sin(th) * s },
        life: life * (0.5 + Math.random()), size: [size, size * 0.3], color, color2: [color[0] * 0.6, color[1] * 0.3, color[2] * 0.2],
        alpha: [1, 0], drag: 1.2, gravity,
      });
    }
  }
  fireball(pos, vel) {
    for (let i = 0; i < 3; i++) this.fire.spawn({
      pos: { x: pos.x + (Math.random() - 0.5) * 0.15, y: pos.y + (Math.random() - 0.5) * 0.15, z: pos.z + (Math.random() - 0.5) * 0.15 },
      vel: { x: vel.x * 0.05, y: 0.4, z: vel.z * 0.05 },
      life: 0.35, size: [0.9, 0.2], color: [3, 1.7, 0.6], color2: [1.6, 0.25, 0.04], alpha: [1, 0], drag: 2, buoyancy: 1, spin: 4,
    });
  }
  energy(pos, color = [0.6, 3, 0.5], n = 1, spread = 0.5, up = 1.5) {
    const r = () => (Math.random() - 0.5) * 2;
    for (let i = 0; i < n; i++) this.spark.spawn({
      pos: { x: pos.x + r() * spread, y: pos.y + r() * spread, z: pos.z + r() * spread },
      vel: { x: r() * 0.5, y: up * Math.random(), z: r() * 0.5 }, life: 0.6 + Math.random() * 0.8,
      size: [0.12, 0.02], color, alpha: [1, 0], drag: 1, turb: 2,
    });
  }
}
