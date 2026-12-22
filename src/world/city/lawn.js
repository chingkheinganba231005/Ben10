// Grass that stands up: tufts in a patch around the player that wraps along as they walk. Two maps tell the shader where
// lawns are and how high the ground is (the park's hills, the flat lawns between the streets); the colour comes from the
// ground's own texture, so the patch has no visible rim. Blades part around the player and lie down in a gust.
import * as THREE from 'three';
import { CURB, NORTH_Z, QUAY_X, SW_Z, WEST_X, rng } from './plan.js';
import { G, GT } from './ground.js';
import { LAKE } from './land.js';
import { cityLit } from './shade.js';

const sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Lawn {
  constructor(tex, land, zones, footprints, { count = 11000, patch = 30 } = {}) {
    this.patch = patch; this.count = count; this.R = rng(31); this._maps(land, zones, footprints); const R = this.R;
    const geo = (build, n) => { const P = [], N = [], T = [], I = []; const vert = (x, y, z, nx, nz, t, f) => { P.push(x, y, z); N.push(nx, 1, nz); T.push(t, f); return T.length / 2 - 1; }; build(vert, (a, b, c) => I.push(a, b, c));
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); g.instanceCount = n;
      const O = new Float32Array(n * 4); for (let i = 0; i < n; i++) O.set([(R() - .5) * patch, (R() - .5) * patch, R() * 6.283, R()], i * 4); g.setAttribute('aOff', new THREE.InstancedBufferAttribute(O, 4)); return g; };
    const blades = geo((v, t) => { for (let b = 0; b < 7; b++) { // seven single blades spread over a hand's breadth
      const a = R() * 6.283, q = b ? .035 + R() * .125 : 0, ox = Math.cos(a) * q, oz = Math.sin(a) * q, f = R() * 6.283, c = Math.cos(f), n = Math.sin(f), l = .018 + R() * .05, h = .55 + R() * .45, w = .0065 + R() * .003; t(v(ox + n * w, 0, oz - c * w, c * .2, n * .2, 0, 0), v(ox - n * w, 0, oz + c * w, c * .2, n * .2, 0, 0), v(ox + c * l, h, oz + n * l, c * .2, n * .2, 1, 0)); } }, count);
    const flowers = geo((v, t) => { t(v(-.0035, 0, 0, 0, 0, 0, .5), v(.0035, 0, 0, 0, 0, 0, .5), v(0, 1, 0, 0, 0, 1, .5)); for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283, d = .32, q = (o, r) => [Math.cos(a + o) * r, Math.sin(a + o) * r], [ax, az] = q(-d, .017), [bx, bz] = q(d, .017), [cx, cz] = q(0, .025), o = v(0, 1, 0, 0, 0, 1, 1), A = v(ax, 1.02, az, 0, 0, 1, 1), B = v(bx, 1.02, bz, 0, 0, 1, 1), C = v(cx, 1.0, cz, 0, 0, 1, 1); t(o, B, A); t(A, B, C); }
      for (let k = 0; k < 4; k++) { const a = k / 4 * 6.283, b = a + 1.571; t(v(0, 1.07, 0, 0, 0, 1, 2), v(Math.cos(b) * .0075, 1.045, Math.sin(b) * .0075, 0, 0, 1, 2), v(Math.cos(a) * .0075, 1.045, Math.sin(a) * .0075, 0, 0, 1, 2)); } }, Math.round(count * .11));
    const u = this.u = { uC: { value: new THREE.Vector2() }, uP: { value: patch }, uT: { value: 0 }, uPush: { value: new THREE.Vector3(0, 0, -99) }, uWave: { value: new THREE.Vector4(0, 0, 9, 0) }, tPark: { value: this.park }, tLawn: { value: this.lawn }, uPk: { value: new THREE.Vector4(...this.pr) }, uLw: { value: new THREE.Vector4(...this.lr) }, tArG: { value: tex.ground.d } };
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: .6, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        precision highp sampler2DArray; attribute vec4 aOff; uniform vec2 uC; uniform float uP, uT; uniform vec3 uPush; uniform vec4 uWave, uPk, uLw; uniform sampler2D tPark, tLawn; uniform sampler2DArray tArG; varying vec3 vGr;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(normal.x, 1.0, normal.z));')
        .replace('#include <begin_vertex>', `
        vec2 wp = aOff.xy + uP * floor((uC - aOff.xy) / uP + 0.5); float r1 = fract(aOff.w * 7.31), r2 = fract(aOff.w * 13.7), r3 = fract(aOff.w * 29.3), den, gy, pk = step(${NORTH_Z.toFixed(1)}, wp.y);
        if (pk > 0.5) { vec2 t = textureLod(tPark, (wp - uPk.xy) * uPk.zw, 0.0).rg; gy = t.r; den = t.g; } else { den = smoothstep(0.86, 1.0, textureLod(tLawn, (wp - uLw.xy) * uLw.zw, 0.0).r); gy = ${CURB.toFixed(3)}; }
        float dist = length(wp - uC), edge = 1.0 - smoothstep(uP * 0.30, uP * 0.49, dist), wild = pk * smoothstep(0.35, 0.8, sin(wp.x * 0.11 + sin(wp.y * 0.07) * 2.0) * 0.5 + 0.5), h = mix(mix(0.085, 0.10, pk), 0.21, wild) * (0.7 + 0.6 * r1) * edge * smoothstep(0.02, 0.5, den - r2 * 0.45);
        float c = cos(aOff.z), s = sin(aOff.z); vec3 p = position; if (uv.y > 0.25) { h *= 1.25; p *= step(mix(0.90, 0.55, wild), r3) * step(0.03, h) * pk * (0.8 + 0.5 * r1); } else p.xz *= mix(1.0, 1.25, wild) * smoothstep(0.006, 0.03, h); p.y *= h; p *= step(0.006, h);
        vec3 transformed = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c); float t2 = uv.x * uv.x, wind = sin(uT * 1.7 + wp.x * 0.31 + wp.y * 0.23) * 0.5 + sin(uT * 3.9 + wp.x * 1.1 - wp.y * 0.7) * 0.22; transformed.xz += vec2(0.8, 0.45) * (0.10 + wind * 0.22) * t2 * h;
        vec2 away = wp - uPush.xy; float d0 = length(away), press = (1.0 - smoothstep(0.12, 0.62, d0)) * step(abs(uPush.z - gy), 0.5); away /= max(d0, 0.001); transformed.xz += away * press * h * 1.1 * uv.x; transformed.y *= 1.0 - 0.72 * press;
        vec2 gw = wp - uWave.xy; float gd = length(gw), ring = exp(-pow((gd - uWave.z * 17.0) / 1.8, 2.0)) * uWave.w * exp(-uWave.z * 2.2); transformed.xz += gw / max(gd, 0.1) * ring * h * 1.2 * uv.x; transformed.y *= 1.0 - 0.6 * min(ring, 1.0) * uv.x;
        transformed += vec3(wp.x, gy - 0.012, wp.y);
        vec3 base = textureLod(tArG, vec3(wp / ${GT[G.lawn].toFixed(2)}, ${G.lawn}.0), 3.5).rgb; float mm = textureLod(tArG, vec3(wp * mix(0.031, 0.013, pk), 7.0), 2.0).g + textureLod(tArG, vec3(wp.yx * mix(0.0083, 0.0031, pk), 7.0), 2.0).g; base *= mix(1.0, mm * 2.9, mix(0.30, 0.42, pk));
        vGr = base * mix(0.80, 1.55, uv.x) * mix(vec3(0.88, 1.0, 0.80), vec3(1.14, 1.06, 0.95), r2); if (uv.y > 1.5) vGr = vec3(0.70, 0.44, 0.05); else if (uv.y > 0.75) vGr = r1 < 0.45 ? vec3(0.78, 0.76, 0.70) : r1 < 0.8 ? vec3(0.80, 0.56, 0.06) : vec3(0.44, 0.24, 0.62);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr;').replace('#include <map_fragment>', 'diffuseColor.rgb = vGr;')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); // both sides of a blade are lit like the lawn it stands on
    };
    m.customProgramCacheKey = () => 'cityLawn'; cityLit(m); this.mesh = new THREE.Group(); this.mesh.name = 'lawn-grass'; for (const g of [blades, flowers]) { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.receiveShadow = true; this.mesh.add(o); }
  }
  /** Where grass grows: { height, density } for the park every two metres, a plain mask for the town every metre. */
  _maps(land, zones, fp) {
    const x0 = WEST_X - 4, z0 = NORTH_Z, w = 284, d = 98, a = new Uint16Array(w * d * 2), H = THREE.DataUtils.toHalfFloat; for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) { const x = x0 + i * 2, z = z0 + .5 + j * 2, h = land.heightAt(x, z), e = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz), k = (j * w + i) * 2; a[k] = H(h); a[k + 1] = H(sm(.1, 1.3, land.pathDist(x, z)) * (e < 1.7 ? sm(.05, .3, h) : 1) * (1 - .8 * sm(118, 178, z - NORTH_Z)) * (land.slope(x, z) > .5 ? 0 : 1)); }
    const t = this.park = new THREE.DataTexture(a, w, d, THREE.RGFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.pr = [x0 - 1, z0 - .5, 1 / (w * 2), 1 / (d * 2)];
    const X = Math.ceil(QUAY_X - WEST_X), Z = Math.ceil(NORTH_Z - SW_Z), b = this.mask = new Uint8Array(X * Z); this.mw = X; for (const id in zones) { const q = zones[id], bb = q.rects.reduce((o, r) => [Math.min(o[0], r[0]), Math.min(o[1], r[1]), Math.max(o[2], r[2]), Math.max(o[3], r[3])], [1e9, 1e9, -1e9, -1e9]); const base = q.base[0] === G.lawn || q.base[0] === G.grass, fs = fp.filter((f) => f.x1 > bb[0] && f.x0 < bb[2] && f.z1 > bb[1] && f.z0 < bb[3]);
      for (let j = Math.floor(bb[1] - SW_Z); j <= bb[3] - SW_Z; j++) for (let i = Math.floor(bb[0] - WEST_X); i <= bb[2] - WEST_X; i++) { if (i < 0 || j < 0 || i >= X || j >= Z) continue; const x = WEST_X + i + .5, z = SW_Z + j + .5; if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; let g = base; for (const r of q.rects) if (x > r[0] && x < r[2] && z > r[1] && z < r[3]) g = r[4] === G.lawn || r[4] === G.grass; if (g && fs.some((f) => x > f.x0 - .6 && x < f.x1 + .6 && z > f.z0 - .6 && z < f.z1 + .6)) g = false; b[j * X + i] = g ? 255 : 0; } }
    const l = this.lawn = new THREE.DataTexture(b, X, Z, THREE.RedFormat); l.minFilter = l.magFilter = THREE.LinearFilter; l.unpackAlignment = 1; l.needsUpdate = true; this.lr = [WEST_X, SW_Z, 1 / X, 1 / Z];
  }
  /** Is there any lawn within reach of the patch? */
  _any(x, z) { if (z > NORTH_Z - this.patch * .4) return z < NORTH_Z + 210; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const a = Math.floor(x + i * this.patch * .22 - WEST_X), b = Math.floor(z + j * this.patch * .22 - SW_Z); if (a >= 0 && b >= 0 && a < this.mw && b * this.mw + a < this.mask.length && this.mask[b * this.mw + a]) return true; } return false; }
  /** A gust runs outwards from a point (city coordinates). */
  wave(x, z, power = 1) { this.u.uWave.value.set(x, z, 0, Math.min(1.6, power)); }
  update(dt, t, x, y, z) {
    if (this._x === undefined || Math.hypot(x - this._x, z - this._z) > 3) { this._x = x; this._z = z; this.mesh.visible = this._any(x, z); } const u = this.u; u.uWave.value.z = Math.min(9, u.uWave.value.z + dt); if (!this.mesh.visible) return; u.uC.value.set(x, z); u.uT.value = t; u.uPush.value.set(x, z, y);
  }
}
