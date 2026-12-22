// Everything around the city: a lakeside park and wooded hills to the north and west with mountains behind them, a
// rocky headland to the south-west, and a bay to the east and south with another shore on its far side. There is always
// something on the horizon. One heightfield (finer near the town) with the same grid used for the water's surface.
import * as THREE from 'three';
import { fbm, valueNoise, clamp, smoothstep as sm, lerp } from '../../core/noise.js';
import { QUAY_X, QUAY_Z, WEST_X, NORTH_Z, SW_Z, YARD_X, WATER_Y, CURB, inCity, rng } from './plan.js';
import { G } from './ground.js';
import { PERTURB } from './texarray.js';
import { cityLit } from './shade.js';

export const LAKE = { x: -60, z: 352, rx: 58, rz: 36, y: -0.35 };
export const BRIDGE = { z: -62, x0: QUAY_X, x1: 1075, hw: 7.2, rise: 19 };
export const TUNNEL = { z: 28, x: -331 };                       // where Union Street leaves town through the western hill
/** Park paths: [halfWidth, [[x,z]…]] */
export const PATHS = [
  [2.2, [[-104, 257], [-104, 275], [-122, 300], [-136, 330], [-134, 366], [-108, 398], [-66, 410], [-20, 402], [14, 376], [24, 346], [16, 314], [-10, 292], [-50, 282], [-90, 284], [-116, 292]]],
  [1.9, [[0, 257], [0, 274], [-10, 292]]], [1.9, [[104, 257], [102, 282], [82, 306], [50, 322], [23, 336]]], [1.9, [[82, 306], [120, 332], [168, 338], [204, 318], [214, 288], [206, 257]]],
  [1.7, [[-134, 366], [-176, 372], [-220, 350], [-240, 312], [-222, 280], [-204, 257]]], [1.5, [[-240, 312], [-272, 300], [-296, 270]]],
];
/** Along the paths: a lamp and a bench at each of these. The bandstand stands on the lawn before the lake. */
export const PARK_SEATS = [[-106, 270], [-118, 296], [-133, 322], [-137, 352], [-120, 392], [-84, 407], [-40, 409], [-2, 394], [21, 362], [22, 330], [0, 298], [-32, 284], [-70, 280], [100, 276], [86, 300], [56, 318], [108, 324], [150, 337], [196, 324], [213, 296]], BANDSTAND = { x: -62, z: 296, r: 4.6 };
const pathDist = (x, z) => { let d = 1e9; for (const [w, P] of PATHS) for (let i = 1; i < P.length; i++) { const [ax, az] = P[i - 1], [bx, bz] = P[i], ux = bx - ax, uz = bz - az, t = clamp(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz), 0, 1); d = Math.min(d, Math.hypot(x - ax - ux * t, z - az - uz * t) - w); } return d; };

const coastE = (z) => { const t = z - 264; return t <= 0 ? QUAY_X : QUAY_X + 24 * sm(0, 70, t) + 26 * Math.sin(t / 85) * sm(20, 120, t) + 9 * valueNoise(z * .03, 3) * sm(0, 60, t) + 1000 * sm(430, 1500, t); };
const coastS = (x) => { const t = YARD_X - x; return t <= 0 ? QUAY_Z : QUAY_Z + 46 * sm(0, 34, t) * (1 - sm(52, 96, t)) - 74 * sm(66, 122, t) * (1 - sm(170, 250, t)) - .62 * Math.max(0, t - 230) + 13 * valueNoise(x * .035, 9) * sm(0, 40, t); };
const outside = (x, z) => Math.min(Math.hypot(Math.max(0, WEST_X - x, x - QUAY_X), Math.max(0, SW_Z - z, z - NORTH_Z)), Math.hypot(Math.max(0, YARD_X - x, x - QUAY_X), Math.max(0, QUAY_Z - z, z - SW_Z)));
export const bridgeY = (x) => BRIDGE.rise * Math.sin(Math.PI * clamp((x - BRIDGE.x0) / (BRIDGE.x1 - BRIDGE.x0), 0, 1)) ** .82;

/** Ground height at any point outside the town (city coordinates); out: optional record of what the ground is. */
export function landHeight(x, z, out) {
  if (inCity(x, z)) return CURB;
  const LE = coastE(z) - x, LS = z - coastS(x), L1 = Math.min(LE, LS), r = Math.hypot(x, z + 130), a = Math.atan2(z + 130, x), L2 = r - (1080 + 150 * fbm(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2, 3)), L = Math.max(L1, L2);
  const dc = outside(x, z); let h = 0, kind = 0, h2 = 0; const wf = L1 <= 0 ? 1 : L2 <= 0 ? 0 : sm(0, 1, L2 / (L1 + L2)); // how much this is the far shore's land
  if (wf < 1) {
    const tw = Math.max(0, WEST_X - x), tn0 = Math.max(0, z - NORTH_Z), tn = Math.max(0, tn0 - 172), sw = sm(-330, -420, z) * sm(-200, -230, x);
    const mod = .62 + .75 * fbm(x * .0042, z * .0042, 3) + .16 * fbm(x * .017, z * .017, 2);
    const hw = (sm(5, 250, tw) * 56 + sm(190, 760, tw) * 52) * (1 - .82 * sw), hn = sm(0, 330, tn) * 58 + sm(240, 900, tn) * 54, hill = Math.hypot(hw, hn) * clamp(mod, .3, 1.5);
    const rid = 1 - Math.abs(fbm(x * .0019 + 3, z * .0019 + 8, 5)) * 1.9, mt = sm(560, 1350, dc) * sm(-640, 100, z - Math.min(0, tw * .4 - 300)) * (120 + 210 * clamp(rid, 0, 1));
    h = CURB + Math.max(0, hill) + mt;
    if (tn0 > 0 && tn0 < 420) { // the park: soft lawns around the lake
      const pk = sm(3, 45, tn0) * (1 - sm(140, 260, tn0)); h += pk * (1.5 + 2.6 * fbm(x * .011 + 7, z * .011, 3)) * sm(0, 12, tw > 0 ? 12 - tw : 12);
      const e = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) + .10 * valueNoise(x * .06, z * .06); h = lerp(LAKE.y - 2.4 * (1 - sm(.3, .95, e)) - .1, h, sm(.86, 1.35, e)); if (e < .97) kind = 2;
    }
    // the headland: bare grass and rock above the cliffs
    if (sw > 0) { h += sw * sm(3, 60, dc) * (7 + 9 * fbm(x * .02, z * .02, 3)) * sm(0, 26, L1); }
    // the hillside over the tunnel mouth
    const tb = Math.exp(-((z - TUNNEL.z) ** 2) / 420) * sm(TUNNEL.x + 1.2, TUNNEL.x - 1.4, x) * (1 - sm(60, 170, -x + TUNNEL.x)); if (tb > .004) h = Math.max(h, CURB + 11.5 * tb);
    const W = lerp(48, 11, clamp(sw * 1.4, 0, 1)); if (L1 < W && dc > .01) { h = lerp(WATER_Y - .05, h, sm(-1, W, L1)); if (sw < .5) kind = 1; else kind = 3; }
    // level ground beside the outermost roads
    h = lerp(CURB, h, sm(0, 7, Math.max(dc - 1, 0)) || 0);
    // the way into the tunnel
    if (x > TUNNEL.x - .5 && x < WEST_X + 1) h = lerp(-.12, h, sm(5.6, 13, Math.abs(z - TUNNEL.z)));
  }
  if (wf > 0) { // the far shore
    const mod = .55 + .9 * fbm(x * .0036 + 20, z * .0036, 3); h2 = WATER_Y + sm(0, 60, L2) * 5 + sm(20, 380, L2) * 78 * clamp(mod, .1, 1.5) + sm(300, 950, L2) * (95 + 210 * clamp(1 - Math.abs(fbm(x * .0021, z * .0021 + 4, 4)) * 1.9, 0, 1)); h = lerp(h, h2, wf);
  }
  if (L < 0) { const wall = 5.4 * Math.max(sm(300, 262, z) * (x > QUAY_X - 1 ? 1 : 0), sm(YARD_X - 26, YARD_X, x) * (z < QUAY_Z + 1 ? 1 : 0)); h = WATER_Y - .05 - Math.max(Math.min(15, -L * .15), Math.min(wall, wall)); kind = 1; }
  if (out) { out.L = L; out.dc = dc; out.kind = kind; out.far = wf > .5; }
  return h;
}

const LIP = .3; // the sea is deep right up to the quay's walls
function axis(knots, lo, hi, fine, grow) { // coordinates through the given lines: fine steps between them, growing outwards
  const s = [...knots].sort((a, b) => a - b), o = [];
  for (let i = 1; i < s.length; i++) { const n = Math.max(1, Math.round((s[i] - s[i - 1]) / fine)); for (let k = 0; k < n; k++) o.push(lerp(s[i - 1], s[i], k / n)); } o.push(s[s.length - 1]);
  let d = fine, v = o[0]; const a = []; while (v > lo) { v -= d; a.unshift(v); d *= grow; } v = o[o.length - 1]; d = fine; const b = []; while (v < hi) { v += d; b.push(v); d *= grow; } return Float32Array.from([...a, ...o, ...b]);
}

export class Land {
  constructor() { this.group = new THREE.Group(); this.group.name = 'land'; }

  build(tex, { quality = 1, bridgeTex } = {}) {
    const f = quality < 1 ? 8 : 6.5, X = this.X = axis([-520, TUNNEL.x - 2, TUNNEL.x, WEST_X, WEST_X - 4, YARD_X, YARD_X - 4, -140, 40, QUAY_X, QUAY_X + LIP, 330], -860, 700, f, 1.07), Z = this.Z = axis([-640, QUAY_Z - LIP, QUAY_Z, SW_Z - 4, SW_Z, TUNNEL.z - 11.6, TUNNEL.z - 5.4, TUNNEL.z + 5.4, TUNNEL.z + 11.6, NORTH_Z, NORTH_Z + 4, 560], -900, 860, f, 1.07), nx = X.length, nz = Z.length;
    const H = this.H = new Float32Array(nx * nz), K = new Array(nx * nz), rec = {};
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const e = 1e-3, x = X[i], z = Z[j], k = j * nx + i; // on the town's edge take the height just outside it
      H[k] = landHeight(x, z, rec); const c = inCity(x + e, z + e) || inCity(x - e, z - e) || inCity(x + e, z - e) || inCity(x - e, z + e); if (c) { H[k] = x < 0 && Math.abs(z - TUNNEL.z) < 5.5 ? -.12 : CURB; rec.dc = 0; rec.L = 50; rec.kind = 0; } K[k] = { ...rec, c }; }
    // ---- terrain chunks
    const CH = 700, N = (i, j) => { const a = H[j * nx + Math.max(0, i - 1)], b = H[j * nx + Math.min(nx - 1, i + 1)], c = H[Math.max(0, j - 1) * nx + i], d = H[Math.min(nz - 1, j + 1) * nx + i], v = new THREE.Vector3((a - b) / (X[Math.min(nx - 1, i + 1)] - X[Math.max(0, i - 1)]), 1, (c - d) / (Z[Math.min(nz - 1, j + 1)] - Z[Math.max(0, j - 1)])); return v.normalize(); };
    const P = [], NN = [], W = [], T = [], H2 = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = X[i], z = Z[j], h = H[k], n = N(i, j), q = K[k]; P.push(x, h, z); NN.push(n.x, n.y, n.z); paint(x, z, h, n, q);
    }
    function paint(x, z, h, n, q) {
      const nse = fbm(x * .03, z * .03, 3), park = z > NORTH_Z - 1 && z < NORTH_Z + 190 && x > WEST_X - 20 ? 1 - sm(120, 185, z - NORTH_Z + nse * 40) : 0, slope = 1 - n.y;
      let sand = q.kind === 1 ? sm(26, 8, q.L + nse * 14) : 0, rock = Math.max(sm(.16, .34, slope + nse * .06), q.kind === 3 ? sm(.05, .2, slope) : 0, sm(150, 260, h + nse * 60) * .8); if (q.c) rock = 0;
      let wood = (1 - park) * sm(8, 34, q.dc + nse * 22) * (q.kind === 3 ? .15 : 1); if (z < -365 && x < YARD_X && x > -520) wood *= .2; sand *= 1 - rock; wood *= (1 - sand) * (1 - rock * .8);
      const lawn = Math.max(0, 1 - sand - rock - wood); W.push(lawn * 255, wood * 255, rock * 255, sand * 255); T.push(park * 255, Math.max(0, Math.min(255, 128 + nse * 150)));
    }
    // the ring: polar rows from just inside the grid's edge out to the mountains
    const X0 = X[0], X1 = X[nx - 1], Z0 = Z[0], Z1 = Z[nz - 1], cz0 = (Z0 + Z1) / 2, cx0 = (X0 + X1) / 2, NA = quality < 1 ? 168 : 224, rows = []; let rr = .94; while (rr < 3.2) { rows.push(rr); rr *= 1 + .045 * Math.min(1.7, rr); }
    const ringBase = P.length / 3, hx = (X1 - X0) / 2, hz = (Z1 - Z0) / 2, RP = []; for (const q of rows) for (let i = 0; i < NA; i++) { // squarish near the grid, round further out
      const a = i / NA * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), m = 1 / Math.max(Math.abs(c), Math.abs(sn)), k = lerp(m, 1.12, sm(1, 1.9, q)); RP.push([cx0 + c * k * hx * q, cz0 + sn * k * hz * q]); }
    RP.forEach(([x, z], n) => { const e = 9, h = landHeight(x, z, rec), q = { ...rec }, nn = new THREE.Vector3(landHeight(x - e, z) - landHeight(x + e, z), e * 2, landHeight(x, z - e) - landHeight(x, z + e)).normalize(), inside = Math.abs(x - cx0) < hx && Math.abs(z - cz0) < hz; P.push(x, h - (inside ? 3 : 0), z); NN.push(nn.x, nn.y, nn.z); paint(x, z, h, nn, q); H2.push(h); K.push({ ...q, c: false }); });
    this.K = K; const I = new Map(), dep = [], wi = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1, cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2; if (inCity(cx, cz) || (cx > TUNNEL.x - 2 && cx < TUNNEL.x && Math.abs(cz - TUNNEL.z) < 11.6)) continue; // (open behind the tunnel's portal)
      const mn = Math.min(H[a], H[b], H[c], H[d]), mx = Math.max(H[a], H[b], H[c], H[d]), inLake = Math.hypot((cx - LAKE.x) / LAKE.rx, (cz - LAKE.z) / LAKE.rz) < 1.7;
      if (inLake ? mn < LAKE.y + .1 : mn < WATER_Y + .1) wi.push([a, b, c, d, inLake]);
      if (mx < WATER_Y - 9 || (cx > QUAY_X && cx < QUAY_X + LIP && cz < NORTH_Z) || (cz < QUAY_Z && cz > QUAY_Z - LIP && cx > YARD_X && cx < QUAY_X + LIP)) continue; /* the quay's stone wall stands here */ const key = Math.floor(cx / CH) * 99 + Math.floor(cz / CH); (I.get(key) || I.set(key, []).get(key)).push(a, c, b, b, c, d);
    }
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < NA; i++) {
      const i1 = (i + 1) % NA, q = [j * NA + i, j * NA + i1, (j + 1) * NA + i, (j + 1) * NA + i1], [a, b, c, d] = q.map((v) => v + ringBase), hs = q.map((v) => H2[v]), cx = (RP[q[0]][0] + RP[q[3]][0]) / 2, cz = (RP[q[0]][1] + RP[q[3]][1]) / 2;
      if (q.every((v) => Math.abs(RP[v][0] - cx0) < hx - 1 && Math.abs(RP[v][1] - cz0) < hz - 1)) continue;
      if (Math.min(...hs) < WATER_Y + .1) wi.push([a, b, c, d, false, true]); if (Math.max(...hs) < WATER_Y - 9) continue;
      const key = 'r' + Math.floor(i / (NA / 8)); (I.get(key) || I.set(key, []).get(key)).push(a, b, c, b, d, c);
    }
    const pa = new THREE.Float32BufferAttribute(P, 3), na = new THREE.Float32BufferAttribute(NN, 3), wa = new THREE.BufferAttribute(new Uint8Array(W), 4, true), ta = new THREE.BufferAttribute(new Uint8Array(T), 2, true); this.mat = landMaterial(tex);
    for (const idx of I.values()) { const g = new THREE.BufferGeometry(); g.setAttribute('position', pa); g.setAttribute('normal', na); g.setAttribute('wgt', wa); g.setAttribute('aux', ta); g.setIndex(idx); const box = new THREE.Box3(), v = new THREE.Vector3(); for (const q of idx) box.expandByPoint(v.fromBufferAttribute(pa, q)); g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; m.name = 'land'; this.group.add(m); }
    this.tris = [...I.values()].reduce((s, q) => s + q.length / 3, 0);
    // ---- water on the same grid, so the shore line and the depth fit the ground exactly
    const wp = [], wd = [], wx = []; const wid = new Map(), wv = (k, lake) => { const key = k * 2 + (lake ? 1 : 0); let q = wid.get(key); if (q === undefined) { q = wp.length / 3; wid.set(key, q); const y = lake ? LAKE.y : WATER_Y; wp.push(P[k * 3], y, P[k * 3 + 2]); wd.push(y - (k < H.length ? H[k] : H2[k - ringBase]) + (K[k].c ? 7 : 0), lake ? 0 : 1); } return q; };
    for (const [a, b, c, d, lk, rg] of wi) rg ? wx.push(wv(a, lk), wv(b, lk), wv(c, lk), wv(b, lk), wv(d, lk), wv(c, lk)) : wx.push(wv(a, lk), wv(c, lk), wv(b, lk), wv(b, lk), wv(c, lk), wv(d, lk));
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute('normal', new THREE.Float32BufferAttribute(wp.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); wg.setAttribute('dep', new THREE.Float32BufferAttribute(wd, 2)); wg.setIndex(wx);
    this.water = new THREE.Mesh(wg, waterMaterial()); this.water.name = 'water'; this.water.renderOrder = 1; this.water.receiveShadow = false; this.group.add(this.water);
    this.group.add(this._paths(tex), this._farCity());
    return this;
  }

  /** Height of the drawn terrain (same triangles). */
  heightAt(x, z) {
    const X = this.X, Z = this.Z, nx = X.length, nz = Z.length; if (x <= X[0] || x >= X[nx - 1] || z <= Z[0] || z >= Z[nz - 1]) return 0;
    const find = (A, v) => { let a = 0, b = A.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (A[m] <= v) a = m; else b = m; } return a; };
    const i = find(X, x), j = find(Z, z), u = (x - X[i]) / (X[i + 1] - X[i]), v = (z - Z[j]) / (Z[j + 1] - Z[j]), H = this.H, a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i], d = H[(j + 1) * nx + i + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  update(t) { WU.uTime.value = t; }
  /** What the water mirrors at a flat angle: the trees round the lake, the hills across the bay. */
  setSun(T) { const [s, k] = T.tree, f = T.fog; WU.uShoreL.value.setRGB(...[.05, .075, .035].map((c, i) => c * (k[i] * 1.1 + s[i] * .5))); WU.uShoreS.value.setRGB(f.r * .52, f.g * .52, f.b * .50); }

  _paths(tex) { // ribbons of fine gravel laid on the lawn
    const P = [], N = [], UV = [], E = [], I = []; let v = 0;
    for (const [hw, pts] of PATHS) {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), L = curve.getLength(), n = Math.ceil(L / 1.6), q = new THREE.Vector3(), t = new THREE.Vector3(); const b = v;
      for (let i = 0; i <= n; i++) { curve.getPointAt(i / n, q); curve.getTangentAt(i / n, t); for (const s of [-1, -.45, .45, 1]) { const x = q.x - t.z * hw * s, z = q.z + t.x * hw * s; P.push(x, (z < NORTH_Z ? CURB : this.heightAt(x, z)) + (Math.abs(s) === 1 ? .008 : .045), z); N.push(0, 1, 0); UV.push(x / 3, z / 3); E.push(Math.abs(s) === 1 ? 0 : 1); v++; } if (i < n) for (let k = 0; k < 3; k++) { const a = b + i * 4 + k; I.push(a, a + 1, a + 4, a + 1, a + 5, a + 4); } }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('edge', new THREE.Float32BufferAttribute(E, 1)); g.setIndex(I);
    const m = new THREE.MeshStandardMaterial({ roughness: 1, color: 0xffffff, envMapIntensity: .6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tArD = { value: tex.d }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float edge; varying float vE; varying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = edge; vP = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray tArD; varying float vE; varying vec2 vP;').replace('#include <map_fragment>', `vec3 pg = texture(tArD, vec3(vP, ${G.gravel}.0)).rgb; float pe = vE + (pg.g - 0.25) * 1.4 + texture(tArD, vec3(vP * 0.21, 7.0)).g * 0.8 - 0.75; if (pe < 0.0) discard; float big = texture(tArD, vec3(vP * 0.13, 0.0)).g, fine = texture(tArD, vec3(vP * 2.3, ${G.gravel}.0)).g; diffuseColor.rgb = mix(vec3(0.20, 0.155, 0.105), vec3(0.46, 0.385, 0.285), clamp(pg.g * 1.1 + fine * 0.7 - 0.15, 0.0, 1.0)) * (0.78 + 0.55 * big) * mix(0.62, 1.0, smoothstep(0.0, 0.75, pe));`);
    }; m.customProgramCacheKey = () => 'parkPath';
    const mesh = new THREE.Mesh(g, cityLit(m)); mesh.name = 'paths'; mesh.receiveShadow = true; return mesh;
  }

  _farCity() { // towers and houses on the other side of the bay, lit windows and all, seen through the haze
    const R = rng(77), list = [], T = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), rec = {};
    const town = (ang, spread, n, hmax) => { for (let k = 0; k < n; k++) { const g = (R() + R() + R()) / 1.5 - 1, a = ang + g * spread; for (let r = 940; r < 1500; r += 12) { const x = Math.cos(a) * r, z = Math.sin(a) * r - 130, h = landHeight(x, z, rec); if (h < WATER_Y + 2.2) continue; const rr = r + R() ** 1.6 * 260, px = Math.cos(a) * rr, pz = Math.sin(a) * rr - 130; if (Math.abs(pz - BRIDGE.z) < 26 && px < 1190) break; const c = Math.max(0, 1 - Math.abs(g) * 1.25), H = (16 + R() * 26) * (1 + c * c * (hmax / 26) * R() ** 1.3), w = 14 + R() * 20 + H * .06; list.push([px, landHeight(px, pz) - 3, pz, w, H + 3, w * (.7 + R() * .6), a + R() * .3, R()]); break; } } };
    town(-.30, .30, 82, 165); town(.30, .16, 24, 34); town(-.92, .18, 26, 46); town(-1.42, .24, 44, 100); town(-1.95, .16, 18, 26);
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0); g.deleteAttribute('uv'); const m = new THREE.MeshStandardMaterial({ roughness: .55, envMapIntensity: .9 });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL, vNl; varying float vSd;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vL = position * sc; vNl = normal; vSd = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL, vNl; varying float vSd;').replace('#include <map_fragment>', `
        float u = abs(vNl.x) > 0.5 ? vL.z : vL.x; vec2 q = vec2(u / 3.4, vL.y / 3.6), f = abs(fract(q) - 0.5); float aa = clamp(fwidth(q.x) * 1.5, 0.0, 1.0), wn = step(f.x, 0.5 * mix(0.55, 0.92, step(0.6, vSd))) * step(f.y, 0.31) * (1.0 - step(0.5, abs(vNl.y))); wn = mix(wn, 0.38, aa);
        vec3 wall = mix(mix(vec3(0.62, 0.60, 0.56), vec3(0.50, 0.40, 0.34), step(0.35, vSd) * step(vSd, 0.6)), vec3(0.42, 0.50, 0.56), step(0.6, vSd)); diffuseColor.rgb = mix(wall, vec3(0.10, 0.13, 0.17), wn);`);
    }; m.customProgramCacheKey = () => 'farCity';
    const im = new THREE.InstancedMesh(g, m, list.length); list.forEach(([x, y, z, w, h, d, r], i) => im.setMatrixAt(i, T.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(up, -r), new THREE.Vector3(w, h, d)))); im.name = 'farCity'; im.computeBoundingSphere(); this.farCount = list.length; return im;
  }

  /** Trees on the hills, the headland, the park and the far shore. add(kind, x, y, z, scale, rot, tint). */
  plant(add, quality = 1) {
    const R = rng(4711), rec = {}, K = quality < 1 ? 1.25 : 1, put = (x, z, kinds, s0, s1, sink = .15) => { const k = kinds[Math.floor(R() * kinds.length)]; add(k, x, this.heightAt(x, z) - sink, z, s0 + (s1 - s0) * R(), R() * 6.283, .82 + R() * .3); };
    const wood = [2, 3, 5, 6, 5, 3, 2, 6, 0];
    const field = (x0, x1, z0, z1, st, near, far, scale) => { for (let x = x0; x < x1; x += st) for (let z = z0; z < z1; z += st) {
      const px = x + (R() - .5) * st * .95, pz = z + (R() - .5) * st * .95, dc = outside(px, pz); if (dc < near || dc >= far || inCity(px, pz)) continue; if (pz > NORTH_Z && pz < NORTH_Z + 178 && px > WEST_X - 4 && px < QUAY_X + 60) continue;
      const h = landHeight(px, pz, rec); if (rec.L < 16 || h < 1) continue; const s = this.slope(px, pz); if (s > .62 || h > 215 - R() * 60) continue; const cl = fbm(px * .013, pz * .013, 3); if (cl < -.2 && R() < .8) continue;
      if (Math.abs(pz - TUNNEL.z) < 9 && px > TUNNEL.x - 9) continue; if (pz < -372 && px > -470 && R() < .86) continue; put(px, pz, h > 90 ? [5, 6, 5, 6, 3] : cl > .16 ? [5, 6, 6, 5, 2] : wood, .8 * scale, 1.25 * scale, .25 * scale);
    } };
    field(-660, 560, -760, 800, 8.2 * K, 9, 230, 1); field(-1000, 900, -900, 1100, 13.5 * K, 230, 560, 1.35); field(-1500, 1500, -1300, 1500, 27 * K, 560, 1050, 2.1);
    // far shore: clumps, large because each stands for several trees
    for (let a = -2.35; a < .85; a += .0125 * K) for (let r = 960; r < 1500; r += 34 * K) { const b = a + (R() - .5) * .02, q = r + (R() - .5) * 30, x = Math.cos(b) * q, z = Math.sin(b) * q - 130, h = landHeight(x, z, rec); if (!rec.far || h < 3 || h > 170 || R() < .32 || (Math.abs(z - BRIDGE.z) < 24 && x < 1200)) continue; put(x, z, [2, 3, 2, 5], 1.7, 2.7, 1); }
    // the park: loose groups and single trees on the lawns, none on paths or in the lake
    const clear = (x, z, d) => pathDist(x, z) > d && Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) > 1.16; this.pathDist = pathDist;
    const T = this._pt ||= [], far = (x, z, d) => !T.some((p) => Math.hypot(p[0] - x, p[1] - z) < d) && Math.hypot(x - BANDSTAND.x, z - BANDSTAND.z) > 9 && !PARK_SEATS.some(([a, b]) => Math.hypot(a + 2.9 - x, b - z) < 1.8 || Math.hypot(a - x, b - z) < 4.6);
    PATHS.forEach(([hw, pts], n) => { const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), L = c.getLength(), p = new THREE.Vector3(), t = new THREE.Vector3(); for (let s = 7; s < L - 4; s += 11.5) { c.getPointAt(s / L, p); c.getTangentAt(s / L, t); for (const e of [-1, 1]) { const x = p.x - t.z * e * (hw + 2.5), z = p.z + t.x * e * (hw + 2.5); if (z < NORTH_Z + 7 || !clear(x, z, 1.9) || !far(x, z, 7.5) || R() < .1) continue; T.push([x, z]); put(x, z, n % 2 ? [0] : [1], .9, 1.08, .08); } } }); // the paths are avenues
    for (let k = 0; k < 420; k++) { const x = lerp(-306, 236, R()), z = NORTH_Z + 9 + R() * 172; landHeight(x, z, rec); if (rec.L < 22 || !clear(x, z, 3.2) || Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.36) continue; const g = fbm(x * .024 + 40, z * .024, 2); if (g < .02 && R() < .8) continue; if (!far(x, z, g > .16 ? 5.6 : 8.5)) continue; T.push([x, z]); put(x, z, g > .16 ? [2, 3, 2, 3, 4] : [2, 3, 0, 1, 2, 3, 1], .85, 1.2, .1); if (R() < .22) put(x + 2.4 + R() * 2, z + (R() - .5) * 4, [7], .5, .9, .05); }
    for (let k = 0; k < 70; k++) { const a = R() * 6.283, e = 1.12 + R() * .3, x = LAKE.x + Math.cos(a) * LAKE.rx * e, z = LAKE.z + Math.sin(a) * LAKE.rz * e; if (pathDist(x, z) > 1) put(x, z, [7], .55, 1.05, .05); }
  }
  slope(x, z) { const e = 5; return Math.hypot(this.heightAt(x + e, z) - this.heightAt(x - e, z), this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e); }
}

/** Ground blended from the four weights: of the layers present only the strongest two are read. */
function landMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: .6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tArD = { value: tex.d }; sh.uniforms.tArN = { value: tex.n };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 wgt; attribute vec2 aux; varying vec4 vW; varying vec2 vA; varying vec3 vLP; varying vec3 vLN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = wgt; vA = aux; vLP = position; vLN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray tArD, tArN; varying vec4 vW; varying vec2 vA; varying vec3 vLP, vLN; vec3 lN; vec2 lUv;\n${PERTURB}`)
      .replace('#include <map_fragment>', `
        float dist = length(vViewPosition); vec4 w = vW; { float low = smoothstep(0.10, -0.22, vLP.y); w = mix(w, vec4(0.0, 0.0, w.z, 1.0 - w.z), low); } float la = 0.0, lb = 1.0, wa = w.x, wb = w.y; if (wb > wa) { la = 1.0; lb = 0.0; float t = wa; wa = wb; wb = t; }
        if (w.z > wa) { lb = la; wb = wa; la = 2.0; wa = w.z; } else if (w.z > wb) { lb = 2.0; wb = w.z; } if (w.w > wa) { lb = la; wb = wa; la = 3.0; wa = w.w; } else if (w.w > wb) { lb = 3.0; wb = w.w; }
        vec4 LY = vec4(vA.x > 0.5 ? ${G.lawn}.0 : ${G.grass}.0, ${G.forest}.0, ${G.rock}.0, ${G.sand}.0);
        float ia = la < 0.5 ? LY.x : la < 1.5 ? LY.y : la < 2.5 ? LY.z : LY.w, ib = lb < 0.5 ? LY.x : lb < 1.5 ? LY.y : lb < 2.5 ? LY.z : LY.w;
        vec3 an = abs(vLN); vec2 flat_ = vLP.xz / 4.6, side_ = (an.x > an.z ? vec2(vLP.z, vLP.y) : vec2(vLP.x, vLP.y)) / 9.0; lUv = w.z > 0.5 && an.y < 0.8 ? side_ : flat_;
        vec3 ca = texture(tArD, vec3(lUv, ia)).rgb, cb = texture(tArD, vec3(lUv, ib)).rgb; float k = clamp((wa - wb) * 2.2 + (dot(ca, vec3(0.6)) - dot(cb, vec3(0.6))) * 0.9 + 0.5, 0.0, 1.0); if (ia == 2.0) ca = mix(vec3(dot(ca, vec3(0.33))), ca, 0.45) * vec3(0.86, 0.90, 0.66); if (ib == 2.0) cb = mix(vec3(dot(cb, vec3(0.33))), cb, 0.45) * vec3(0.86, 0.90, 0.66); vec3 lc = mix(cb, ca, k);
        lN = mix(texture(tArN, vec3(lUv, ib)).rgb, texture(tArN, vec3(lUv, ia)).rgb, k);
        lc = mix(lc, lc * vec3(0.62, 1.02, 0.45) + vec3(0.004, 0.012, 0.0), w.y * 0.8); float m1 = texture(tArD, vec3(vLP.xz * 0.013, 7.0)).g, m2 = texture(tArD, vec3(vLP.zx * 0.0031, 7.0)).g, big = m1 + m2; lc *= mix(1.0, big * 2.9, 0.42);
        // seen from afar the woods are the colour of their treetops, the grass a little drier
        float fr = smoothstep(180.0, 700.0, dist); vec3 tops = mix(vec3(0.028, 0.052, 0.018), vec3(0.052, 0.078, 0.026), clamp(big * 1.5 - 0.1, 0.0, 1.0)); lc = mix(lc, tops, w.y * fr); lc = mix(lc, lc * vec3(1.12, 1.0, 0.75) + vec3(0.012, 0.008, 0.0), w.x * (1.0 - vA.x) * (0.4 + vA.y * 0.5));
        float wet = smoothstep(1.0, 0.0, vLP.y - ${WATER_Y.toFixed(2)}) * step(vLP.y, 0.2) * w.w; lc *= 1.0 - 0.45 * wet; lN.xy = mix(lN.xy, vec2(0.5), smoothstep(60.0, 260.0, dist));
        diffuseColor.rgb = lc;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(lN.z - 0.5 * wet, 0.35, 1.0);').replace('#include <normal_fragment_maps>', 'normal = cityBump(normal, -vViewPosition, lUv, lN.xy, 1.0);');
  };
  m.customProgramCacheKey = () => 'cityLand'; return cityLit(m);
}

// ------------------------------------------------------------------ water
const WU = { uTime: { value: 0 }, tWave: { value: null }, uShoreL: { value: new THREE.Color(.04, .06, .03) }, uShoreS: { value: new THREE.Color(.2, .28, .36) } };
function waves(n = 256) { // tiling ripple normals from sums of sines in random directions
  const R = rng(9), h = new Float32Array(n * n), W = []; for (let i = 0; i < 46; i++) { const k = 2 + Math.floor(R() ** 1.7 * 26), a = R() * 6.283, kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k); if (kx || ky) W.push([kx, ky, R() * 6.283, 1 / Math.pow(Math.hypot(kx, ky), 1.12)]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0; for (const [kx, ky, p, a] of W) { const v = Math.sin((kx * x + ky * y) / n * 6.28318 + p); s += a * (1 - Math.abs(v)) * 1.3; } h[y * n + x] = s; }
  const d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = (a, b) => h[((y + b + n) % n) * n + (x + a + n) % n], gx = (q(-1, 0) - q(1, 0)) * 2.2, gy = (q(0, -1) - q(0, 1)) * 2.2, l = Math.hypot(gx, gy, 1), i = (y * n + x) * 4; d[i] = (gx / l * .5 + .5) * 255; d[i + 1] = (gy / l * .5 + .5) * 255; d[i + 2] = clamp(h[y * n + x] * 40, 0, 255); d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
function waterMaterial() {
  WU.tWave.value ||= waves(); const m = new THREE.MeshStandardMaterial({ roughness: .1, metalness: 0, transparent: true, envMapIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, WU); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 dep; varying vec2 vDep; varying vec3 vWW;').replace('#include <project_vertex>', '#include <project_vertex>\nvDep = dep; vWW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tWave; uniform float uTime; uniform vec3 uShoreL, uShoreS; varying vec2 vDep; varying vec3 vWW; vec3 wvN; float wvF;')
      .replace('#include <map_fragment>', `
        float wd = length(vViewPosition), sea = vDep.y, tt = uTime; vec2 p = vWW.xz; if (vDep.x < 0.0) discard;
        vec3 a = texture2D(tWave, p * 0.055 + vec2(0.012, 0.017) * tt).xyz, b = texture2D(tWave, p * 0.021 + vec2(-0.011, 0.007) * tt + 0.3).xyz, c = texture2D(tWave, p * 0.0061 + vec2(0.0022, -0.0031) * tt).xyz;
        vec2 n2 = ((a.xy - 0.5) * mix(1.0, 0.2, smoothstep(30.0, 160.0, wd)) + (b.xy - 0.5) * mix(1.1, 0.35, smoothstep(120.0, 600.0, wd)) + (c.xy - 0.5) * 0.9) * mix(0.16, 0.40, sea); wvN = normalize(vec3(n2.x, 1.0, n2.y));
        float dp = vDep.x + (b.z - 0.5) * 0.25 * sea, sh1 = exp(-max(dp, 0.0) * 0.55); vec3 deep = mix(vec3(0.030, 0.060, 0.045), vec3(0.008, 0.050, 0.070), sea), shal = mix(vec3(0.10, 0.13, 0.08), vec3(0.075, 0.20, 0.19), sea);
        float edge = dp + 0.10 * sin(tt * 0.9 + vWW.x * 0.35 + vWW.z * 0.27) - 0.16; wvF = sea * smoothstep(0.55, 0.0, edge) * smoothstep(0.22, 0.62, a.z + b.z * 0.6 - 0.25); wvF += sea * smoothstep(0.86, 1.0, c.z) * smoothstep(0.62, 0.9, a.z) * 0.35 * (1.0 - smoothstep(200.0, 700.0, wd));
        diffuseColor.rgb = mix(mix(deep, shal, sh1), vec3(0.85), clamp(wvF, 0.0, 1.0)); diffuseColor.a = clamp(1.0 - 0.75 * exp(-max(vDep.x, 0.0) * 1.5) + wvF, 0.0, 1.0) * smoothstep(0.0, 0.06, vDep.x);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.09, 0.30, smoothstep(40.0, 900.0, wd)) + wvF * 0.6;').replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wvN, 0.0)).xyz);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        { vec3 mr = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); float lift = c.z * 0.03, sh = 1.0 - smoothstep(mix(0.10, 0.025, sea) + lift, mix(0.24, 0.10, sea) + lift, mr.y); radiance = mix(radiance, mix(uShoreL, uShoreS, sea), sh * mix(0.88, 0.62, sea)); }`);
  };
  m.customProgramCacheKey = () => 'cityWater'; return cityLit(m);
}
