// Every vehicle in the city in one batched draw: bodies and wheels in two levels of detail, tinted paint, brake
// lights, sirens, dents (real geometry, from a small pool of editable bodies) and burnt-out wrecks.
// Data: public/assets/city/cars.bin + cars_c/cars_m.webp (tools/city/bake_cars.py, pack_cars.py). Nose is +z.
import * as THREE from 'three';
import { loadArray } from './texarray.js';
import { cityLit } from './shade.js';

/** Weight in kg and how each type drives. */
export const CAR = {
  taxi: { kg: 1750, vmax: 13, acc: 3.0, hp: 100 }, police: { kg: 1800, vmax: 16, acc: 3.6, hp: 120 }, classic: { kg: 1650, vmax: 12, acc: 2.5, hp: 100 },
  sports: { kg: 1300, vmax: 15, acc: 4.0, hp: 80 }, van: { kg: 2100, vmax: 12, acc: 2.4, hp: 130 }, sedan: { kg: 1600, vmax: 13, acc: 3.0, hp: 100 }, suv: { kg: 2000, vmax: 13, acc: 2.8, hp: 120 }, bus: { kg: 11000, vmax: 10, acc: 1.5, hp: 300 },
};
/** Paint colours (linear): mostly neutrals, as on a real street, plus some with character. */
export const PAINT = [[.82, .82, .80], [.60, .62, .64], [.30, .32, .34], [.055, .06, .07], [.03, .06, .17], [.10, .22, .42], [.40, .035, .03], [.05, .16, .09], [.55, .46, .33], [.12, .30, .30], [.66, .30, .06], [.20, .07, .06]];
const BUS = [[.10, .30, .46], [.52, .10, .07], [.08, .30, .20], [.75, .73, .66]];

function material(c, m) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, envMapIntensity: 0.9 });
  const T = mat.userData.time = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tCc = { value: c }; sh.uniforms.tCm = { value: m }; sh.uniforms.uCt = T;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aux; varying vec2 vCuv; varying vec3 vCp; flat varying vec3 vCk; flat varying vec4 vCi;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vCuv = uv; vCp = position; vCk = aux.xyz; vCi = vec4(1.0, 1.0, 1.0, 0.0);
      #ifdef USE_BATCHING_COLOR
      { int ci = int(getIndirectIndex(gl_DrawID)), cs = textureSize(batchingColorTexture, 0).x; vCi = texelFetch(batchingColorTexture, ivec2(ci % cs, ci / cs), 0); }
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      precision highp sampler2DArray; uniform sampler2DArray tCc, tCm; uniform float uCt; varying vec2 vCuv; varying vec3 vCp; flat varying vec3 vCk; flat varying vec4 vCi; vec3 carM; vec3 carE = vec3(0.0); float carB = 0.0;
      float cH(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float cN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(cH(i), cH(i + vec3(1,0,0)), f.x), mix(cH(i + vec3(0,1,0)), cH(i + vec3(1,1,0)), f.x), f.y), mix(mix(cH(i + vec3(0,0,1)), cH(i + vec3(1,0,1)), f.x), mix(cH(i + vec3(0,1,1)), cH(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `
      vec2 cx = dFdx(vCuv) * 1024.0, cy = dFdy(vCuv) * 1024.0; float cl = clamp(0.5 * log2(max(max(dot(cx, cx), dot(cy, cy)), 1e-6)), 0.0, 3.2); // no deeper: the page's islands would bleed
      vec3 cc = textureLod(tCc, vec3(vCuv, vCk.z), cl).rgb; carM = textureLod(tCm, vec3(vCuv, vCk.z), max(cl - 1.0, 0.0)).rgb;
      float pnt = smoothstep(0.7, 0.95, carM.b), gls = smoothstep(0.2, 0.42, carM.b) * (1.0 - smoothstep(0.58, 0.8, carM.b));
      cc *= mix(vec3(1.0), vCi.rgb, pnt);
      float bits = floor(vCi.a + 0.001); carB = vCi.a - bits; float brk = mod(bits, 2.0), srn = mod(floor(bits / 2.0), 2.0), hd = mod(floor(bits / 4.0), 2.0);
      if (carB > 0.003) { // scorched: soot from the top down, bare rusty metal where the paint is gone
        float n = cN(vCp * 2.6) * 0.55 + cN(vCp * 8.3) * 0.3 + cN(vCp * 27.0) * 0.15, k = smoothstep(0.0, 0.5, carB * 1.5 - n * 0.6 + smoothstep(0.4, 1.5, vCp.y) * 0.12 * step(0.02, carB));
        float g = cN(vCp * 13.0 + 4.0) * 0.6 + cN(vCp * 41.0) * 0.4, r = smoothstep(0.46, 0.62, cN(vCp * 3.7 + 9.0) * 0.5 + g * 0.5) * smoothstep(0.55, 0.95, carB), ash = smoothstep(0.5, 0.75, g) * smoothstep(0.6, 1.0, vCp.y);
        cc = mix(cc, mix(vec3(0.013, 0.012, 0.012) * (0.7 + g), vec3(0.075, 0.040, 0.024) * (0.6 + 0.8 * g), r * 0.85) + ash * 0.022, k * 0.97) * (1.0 - gls * k * 0.8); carM.r = mix(carM.r, 0.95, k); carM.g *= 1.0 - k; gls *= 1.0 - k;
      }
      float lit = 1.0 - step(0.35, carB);
      if (vCk.x > 0.5 && vCk.x < 1.5) carE = vec3(1.0, 0.95, 0.84) * (0.16 + hd * 1.3) * lit;
      else if (vCk.x > 1.5 && vCk.x < 2.5) carE = vec3(1.0, 0.05, 0.03) * (0.05 + brk * 1.5) * lit;
      else if (vCk.x > 2.5) { float f = step(0.5, fract(uCt * 2.4 + (vCk.x > 3.5 ? 0.5 : 0.0))) * step(0.25, fract(uCt * 9.6)); carE = (vCk.x > 3.5 ? vec3(0.08, 0.22, 1.0) : vec3(1.0, 0.06, 0.05)) * (0.04 + srn * f * 5.0) * lit; }
      diffuseColor.rgb = cc;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(carM.r, 0.05);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = carM.g;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float sp = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b)); reflectedLight.directSpecular *= sp > 0.7 ? (0.7 + 0.6 * (1.0 - exp(-(sp - 0.7) * 0.5))) / sp : 1.0; }') // the sun in a windscreen sparkles, it does not explode
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += carE;');
  };
  mat.customProgramCacheKey = () => 'citycars'; return cityLit(mat);
}

/** Soft dark patch under each car, so it sits on the road where the realtime shadow does not reach. */
function blobMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
    vertexShader: 'varying vec2 vU; void main(){ vU = position.xz * 2.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vU; void main(){ vec2 d = max(abs(vU) - vec2(0.62, 0.82), 0.0) / vec2(0.38, 0.18); float a = 1.0 - smoothstep(0.0, 1.0, length(d)); gl_FragColor = vec4(0.012, 0.014, 0.022, a * a * 0.66); }',
  });
}

export class CarFleet {
  constructor({ max = 260, dents = 8 } = {}) { this.max = max; this.nDents = dents; this.cars = []; this.near = 36; this.far = 420; this._m = new THREE.Matrix4(); this._w = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._c = new THREE.Color(); }
  async load(base = './assets/city/', manager = THREE.DefaultLoadingManager) {
    const get = async (u) => { manager.itemStart(u); try { return await (await fetch(u)).arrayBuffer(); } finally { manager.itemEnd(u); } };
    const [buf, c, m] = await Promise.all([get(base + 'cars.bin'), loadArray(base + 'cars_c.webp', { srgb: true, aniso: 1, manager }), loadArray(base + 'cars_m.webp', { aniso: 1, manager })]);
    const hl = new DataView(buf).getUint32(0, true), H = this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), vo = 4 + hl, io = vo + H.verts * 20;
    this.types = {}; this.tex = { c, m };
    const geo = ([v0, nv, i0, ni]) => {
      const ib = new THREE.InterleavedBuffer(new Uint8Array(buf.slice(vo + v0 * 20, vo + (v0 + nv) * 20)), 20), src = ib.array.buffer, P = new Float32Array(nv * 3), i16 = new Int16Array(src), N = new Int8Array(nv * 4), U = new Uint16Array(nv * 2), A = new Uint8Array(nv * 4), u8 = ib.array, u16 = new Uint16Array(src);
      for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { P[i * 3 + k] = i16[i * 10 + k] / H.scale; N[i * 4 + k] = (u8[i * 20 + 8 + k] << 24) >> 24; A[i * 4 + k] = u8[i * 20 + 16 + k]; } U[i * 2] = u16[i * 10 + 6]; U[i * 2 + 1] = u16[i * 10 + 7]; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2, true)); g.setAttribute('aux', new THREE.BufferAttribute(A, 4)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(io + i0 * 2, io + (i0 + ni) * 2)), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
    };
    let nv = 0, ni = 0, mv = 0, mi = 0;
    for (const T of H.types) { T.geo = { near: geo(T.lod.near), wheel: geo(T.lod.wheel), far: geo(T.lod.far) }; for (const k in T.geo) { nv += T.lod[k][1]; ni += T.lod[k][3]; } mv = Math.max(mv, T.lod.near[1]); mi = Math.max(mi, T.lod.near[3]); T.hx = (T.box[1][0] - T.box[0][0]) / 2; T.hz = (T.box[1][2] - T.box[0][2]) / 2; T.h = T.box[1][1]; Object.assign(T, CAR[T.name]); this.types[T.name] = T; }
    const bm = this.mesh = new THREE.BatchedMesh(this.max * 5, nv + mv * this.nDents, ni + mi * this.nDents, material(c, m)); bm.name = 'cars'; bm.castShadow = bm.receiveShadow = true; bm.frustumCulled = false; bm.sortObjects = false; bm.perObjectFrustumCulled = true;
    for (const T of H.types) { T.id = {}; for (const k in T.geo) T.id[k] = bm.addGeometry(T.geo[k]); }
    // shadows come from the simple bodies (their wheels are part of them): a fifth of the triangles, the same outline
    bm.onBeforeShadow = (r, o, cam, sc, g, m2) => {
      const I = bm._instanceInfo, L = this._swap ||= []; L.length = 0; for (const c of this.cars) { if (!c.on || c.lod !== 'near' || c.slot || c.wheelsOff) continue; const q = I[c.id]; L.push(q, q.geometryIndex); q.geometryIndex = c.T.id.far; for (const w of c.w) if (I[w].visible) { I[w].visible = false; L.push(I[w], -1); } }
      bm.onBeforeRender(r, null, sc, g, m2); for (let i = 0; i < L.length; i += 2) if (L[i + 1] < 0) L[i].visible = true; else L[i].geometryIndex = L[i + 1]; bm._visibilityChanged = true;
    };
    this.slots = []; for (let i = 0; i < this.nDents; i++) this.slots.push({ id: bm.addGeometry(H.types[0].geo.near, mv, mi), car: null });
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMaterial(), this.max); this.blobs.frustumCulled = false; this.blobs.count = 0; this.blobs.renderOrder = 1; this.blobs.name = 'carblobs';
    this.group = new THREE.Group(); this.group.add(bm, this.blobs); this.free = []; return this;
  }
  /** A new vehicle. Position is the middle of its footprint on the ground. */
  add(name, x = 0, y = 0, z = 0, yaw = 0, paint = null, R = Math.random) {
    const T = this.types[name], c = this.free.pop() || (this.cars.length < this.max ? this._new() : null); if (!c) return null;
    Object.assign(c, { T, type: name, x, y, z, yaw, pitch: 0, roll: 0, quat: null, v: 0, steer: 0, spin: 0, brake: 0, siren: 0, head: 0, burn: 0, hp: T.hp, on: true, slot: null, wheelsOff: 0, lod: '', moved: true });
    c.paint = paint || (name === 'bus' ? BUS : PAINT)[Math.floor(R() * (name === 'bus' ? BUS : PAINT).length)];
    this.mesh.setColorAt(c.id, this._c.setRGB(...c.paint)); for (const w of c.w) this.mesh.setColorAt(w, this._c.setRGB(.5, .5, .5)); this._flags(c, true); return c;
  }
  _new() { const bm = this.mesh, T = this.head.types[0], c = { id: bm.addInstance(T.id.far), w: [] }; for (let i = 0; i < 4; i++) c.w.push(bm.addInstance(T.id.wheel)); for (const i of [c.id, ...c.w]) bm.setVisibleAt(i, false); this.cars.push(c); return c; }
  remove(c) { if (!c.on) return; c.on = false; this._vis(c, ''); if (c.slot) { c.slot.car = null; c.slot = null; } this.free.push(c); }
  _vis(c, lod) { if (c.lod === lod) return; const bm = this.mesh; bm.setVisibleAt(c.id, lod !== ''); if (lod) bm.setGeometryIdAt(c.id, c.slot ? c.slot.id : c.T.id[lod]); for (let i = 0; i < 4; i++) { const on = (lod === 'near' || (c.slot && lod !== '')) && !(c.wheelsOff & (1 << i)); bm.setVisibleAt(c.w[i], on); if (on) bm.setGeometryIdAt(c.w[i], c.T.id.wheel); } c.lod = lod; }
  _flags(c, force) { const f = Math.min(.99, c.burn) + (c.brake ? 1 : 0) + (c.siren ? 2 : 0) + (c.head || (this.dusk && c.state === 'drive') ? 4 : 0); if (!force && f === c._f) return; c._f = f; const t = this.mesh._colorsTexture, a = t.image.data; a[c.id * 4 + 3] = f; for (const w of c.w) a[w * 4 + 3] = Math.min(.99, c.burn); t.needsUpdate = true; }
  /** Matrix of a car's body: yaw/pitch/roll, or a full quaternion when physics has hold of it. */
  matrix(c, out = this._m) { return out.compose(this._p.set(c.x, c.y, c.z), c.quat || this._q.setFromEuler(this._e.set(c.pitch, c.yaw, c.roll)), this._s); }
  /** Place body, wheels and contact patches; pick levels of detail. Call once a frame. */
  update(cx, cz, t = 0) {
    const bm = this.mesh, B = this.blobs, n2 = this.near * this.near, f2 = this.far * this.far; let nb = 0; bm.material.userData.time.value = t % 100;
    for (const c of this.cars) {
      if (!c.on) continue; const dx = c.x - cx, dz = c.z - cz, d2 = dx * dx + dz * dz; if (d2 > f2) { this._vis(c, ''); continue; }
      const lod = d2 < (c.lod === 'near' ? n2 * 1.15 : n2) ? 'near' : 'far', pop = lod !== c.lod; this._vis(c, lod); this._flags(c);
      if (c.moved || pop) {
        const M = this.matrix(c); bm.setMatrixAt(c.id, M);
        if (lod === 'near' || c.slot) { const T = c.T; for (let i = 0; i < 4; i++) { if (c.wheelsOff & (1 << i)) continue; const L = i & 1, R = i > 1; this._e.set(c.spin * (L ? -1 : 1), L ? Math.PI : 0, 0, 'YXZ'); if (!R) this._e.y += c.steer; this._q2 ||= new THREE.Quaternion(); this._q2.setFromEuler(this._e); this._v2 ||= new THREE.Vector3(); this._w.compose(this._v2.set(L ? -T.tx : T.tx, T.R + (c.sag || 0), R ? -T.ty[1] * -1 : T.ty[0]), this._q2, this._s).premultiply(M); bm.setMatrixAt(c.w[i], this._w); } }
        c.moved = c.v !== 0;
      }
      if (nb < this.max && (!c.quat || c.air < .8)) { const T = c.T, k = c.quat ? 1 - c.air / .8 : 1; this._e.set(0, c.quat ? c.yawQ || 0 : c.yaw, 0, 'YXZ'); this._w.compose(this._p.set(c.x, (c.ground ?? c.y) + .015, c.z), this._q.setFromEuler(this._e), this._s.set(T.hx * 2.3 * k, 1, T.hz * 2.1 * k)); this._s.set(1, 1, 1); B.setMatrixAt(nb++, this._w); }
    }
    B.count = nb; B.instanceMatrix.needsUpdate = true;
  }
  /** Push the bodywork in around a point (car space, metres). Uses one of the few editable bodies. */
  dent(c, lx, ly, lz, r = .8, depth = .25) {
    if (!c.slot) { let s = this.slots.find((q) => !q.car); if (!s) { s = this.slots.reduce((a, b) => (b.car.dentAt < a.car.dentAt ? b : a)); s.car.slot = null; s.car.lod = '?'; } s.car = c; c.slot = s; c.geo = c.T.geo.near.clone(); c.lod = '?'; }
    c.dentAt = performance.now(); const g = c.geo, p = g.attributes.position, n = g.attributes.normal, hit = new THREE.Vector3(lx, ly, lz), v = new THREE.Vector3(), dir = new THREE.Vector3(0, .55, 0).sub(hit), S = this.dentSeed = (this.dentSeed || 0) + 1.7; dir.y *= .5; dir.normalize();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const d = v.distanceTo(hit); if (d > r) continue; let k = 1 - d / r; k = k * k * (3 - 2 * k); const cr = .75 + .5 * Math.sin(v.x * 7.3 + S) * Math.sin(v.y * 9.1 + S * 2) * Math.sin(v.z * 6.7 + S * 3); v.addScaledVector(dir, depth * k * cr); p.setXYZ(i, v.x, Math.max(.06, v.y), v.z); }
    this._normals(g); g.computeBoundingSphere(); this.mesh.setGeometryAt(c.slot.id, g); c.moved = true;
  }
  _normals(g) { // smooth normals recomputed from the bent faces, blended with the original hard edges
    const p = g.attributes.position.array, n = g.attributes.normal, ix = g.index.array, A = new Float32Array(p.length); for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { A[q] += x; A[q + 1] += y; A[q + 2] += z; } }
    for (let i = 0; i < n.count; i++) { const l = Math.hypot(A[i * 3], A[i * 3 + 1], A[i * 3 + 2]) || 1; n.setXYZ(i, A[i * 3] / l, A[i * 3 + 1] / l, A[i * 3 + 2] / l); }
  }
}
