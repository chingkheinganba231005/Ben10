// Life on the water: fishing boats along the harbour wall, a small marina with a jetty to walk on, a cargo ship under
// the crane, sailing boats and buoys out in the bay. All boats are one draw; those that sail follow closed courses.
import * as THREE from 'three';
import { Kit } from './kit.js';
import { L } from './facades.js';
import { CITY_Z, CURB, QUAY_X, QUAY_Z, WATER_Y, rng } from './plan.js';
import { cityLit } from './shade.js';

const DECK = WATER_Y + .55; // top of the jetty
export const JETTY = { z: 150, x0: QUAY_X, x1: QUAY_X + 6.6, x2: 300, hw: 1.25, gate: 1.3, fingers: [247, 255.4, 263.8, 272.2, 280.6, 289, 297.4], len: 9.4 };
const WOOD = [L.planks, [.80, .72, .60]], DARK = [L.planks, [.40, .34, .28]], IRON = [L.metal, [.16, .17, .17]], WHITE = [L.metal, [.90, .90, .86], 1.3], RUST = [L.metal, [.52, .17, .12], 1.2], NAVY = [L.metal, [.13, .22, .34], 1.3], GLASS = [L.metal, [.10, .14, .17], 2];
/** Closed courses over the bay (x, z), clear of the bridge's towers. */
const COURSES = {
  north: [[330, 110], [430, 36], [600, 30], [760, 120], [780, 300], [640, 430], [450, 390], [345, 260]], south: [[300, -170], [420, -118], [640, -126], [820, -220], [800, -420], [600, -510], [400, -450], [306, -310]],
  sea: [[-170, -620], [80, -592], [330, -606], [520, -700], [420, -850], [100, -870], [-180, -810], [-250, -700]], pass: [[300, -300], [372, -130], [380, 40], [330, 250], [520, 340], [650, 130], [650, -130], [500, -390]],
};
/** Who sails where: type, course, start (0–1), metres per second. */
const FLEET = [['sailA', 'north', .05, 2.6], ['sailC', 'north', .34, 2.3], ['sailB', 'north', .7, 2.8], ['sailB', 'south', .16, 2.5], ['sailA', 'south', .52, 2.7], ['sailC', 'south', .83, 2.2], ['sailA', 'sea', .3, 2.6], ['fishing', 'pass', .1, 4.4], ['fishing', 'pass', .62, 4.1], ['fishing', 'sea', .75, 4.6]];
const BUOYS = [[292, 60, 'R'], [318, 60, 'G'], [286, -190, 'R'], [316, -196, 'G'], [430, 210, 'R'], [470, -260, 'G'], [-60, -606, 'R'], [-30, -640, 'G'], [180, -600, 'R']];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _t = new THREE.Vector3();

export class Boats {
  static async load(base, manager) {
    const [buf, tex] = await Promise.all([fetch(base + 'boats.bin').then((r) => r.arrayBuffer()), new THREE.TextureLoader(manager).loadAsync(base + 'boats.webp')]);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; const b = new Boats(); b.tex = tex; const n = new DataView(buf).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), o = 4 + n; b.types = {};
    for (const T of H.types) { const g = new THREE.BufferGeometry(), at = (C, k, s, norm) => new THREE.BufferAttribute(new C(buf, o + T[k], T.nv * s), s, norm); g.setAttribute('position', at(Float32Array, 'p', 3)); g.setAttribute('normal', at(Int8Array, 'n', 4, true)); g.setAttribute('uv', at(Uint16Array, 'u', 2, true)); g.setAttribute('color', at(Uint8Array, 'c', 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, o + T.i, T.ni), 1)); T.geo = g; b.types[T.name] = T; }
    return b;
  }

  /** mat: the city's facade material, for what is built here (jetty, ship). */
  build(mat) {
    this.group = new THREE.Group(); this.group.name = 'boats'; this.list = []; this.colliders = []; this.blockers = []; this.R = rng(5150); const R = this.R;
    // along the harbour wall, bows either way
    for (const [x, d] of [[-196, 1], [-181, 1], [-70, -1], [-54, -1], [-8, 1], [112, -1], [127, -1], [160, 1], [206, 1]]) this.moor('fishing', x, QUAY_Z - 2.35 - R() * .3, d * Math.PI / 2 + (R() - .5) * .03, .62);
    // the marina: a boat on most of the berths, dinghies at the inner ones
    const J = JETTY; J.fingers.forEach((x, i) => { for (const s of [-1, 1]) { if (i === 0) { this.moor(s > 0 ? 'rowing' : 'dinghy', x - 2.0, J.z + s * 4.4, s > 0 ? Math.PI : 0, .42); this.moor('dinghy', x - 4.1, J.z + s * 4.2, (s > 0 ? Math.PI : 0) + .08, .42); continue; } if (R() < .14) continue; this.moor(R() < .5 ? 'yachtA' : 'yachtB', x - 2.45, J.z + s * 7.1, (s > 0 ? Math.PI : 0) + (R() - .5) * .04, .95); } });
    // pulled up at the lake (the rowing boats in the park) and out in the bay
    for (const [x, z, a] of [[-36, 330, .5], [-31, 326, .72], [-92, 338, 2.4]]) this.list.push({ type: 'rowing', x, z, y: null, yaw: a, moored: true, lake: true, ph: R() * 9 });
    for (const [x, z, c] of BUOYS) this.list.push({ type: 'buoy' + c, x, z, yaw: R() * 6, ph: R() * 9, bob: 1.6 });
    this.courses = {}; for (const k in COURSES) { const c = new THREE.CatmullRomCurve3(COURSES[k].map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal'); c.arcLengthDivisions = 160; this.courses[k] = { c, len: c.getLength() }; }
    for (const [type, k, u, v] of FLEET) this.list.push({ type, course: this.courses[k], u, v, sail: type.startsWith('sail'), ph: R() * 9 });
    // one draw for all of them
    let nv = 0, ni = 0; const used = new Set(this.list.map((o) => o.type)); for (const t of used) { nv += this.types[t].nv; ni += this.types[t].ni; }
    const bm = this.mesh = new THREE.BatchedMesh(this.list.length, nv, ni, cityLit(new THREE.MeshStandardMaterial({ map: this.tex, vertexColors: true, roughness: .62, metalness: 0, envMapIntensity: .8, side: THREE.DoubleSide }))); bm.name = 'boats'; bm.castShadow = true; bm.receiveShadow = true; bm.frustumCulled = false; bm.sortObjects = false;
    for (const t of used) this.types[t].id = bm.addGeometry(this.types[t].geo); for (const o of this.list) { o.id = bm.addInstance(this.types[o.type].id); } this.group.add(bm);
    this._lids(); this._wakes(); this._marina(mat); this._ship(mat); return this;
  }
  /** A boat tied up: top = height of its deck above the water, to stand on. */
  moor(type, x, z, yaw, top) {
    this.list.push({ type, x, z, yaw, moored: true, ph: this.R() * 9 }); const T = this.types[type], s = Math.sin(yaw), c = Math.cos(yaw); this.colliders.push({ x, z: z + CITY_Z, ux: c, uz: -s, hx: T.hi[0] * (type === 'rowing' ? .5 : .82), hz: (T.hi[2] - T.lo[2]) / 2 * .84, top: WATER_Y + top, base: WATER_Y - 1.5, boat: true });
    if (type !== 'rowing' && type !== 'dinghy') this.blockers.push({ x, z: z + CITY_Z, ux: c, uz: -s, hx: T.hi[0] * .6, hz: (T.hi[2] - T.lo[2]) / 2 * .8, h: WATER_Y + (type === 'fishing' ? 3 : 2.5) }); // the camera stays out of cabins and booms
  }
  /** Invisible lids inside the open boats: the sea is not drawn through them. */
  _lids() {
    const M = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }); this.lids = []; for (const t of ['rowing', 'dinghy']) { const O = this.list.filter((o) => o.type === t && !o.dry), T = this.types[t], P = [], I = []; if (!O.length || !T.lid) continue; T.lid.forEach(([w, z]) => P.push(w, .03, z, -w, .03, z)); for (let i = 0; i < T.lid.length - 1; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); const m = new THREE.InstancedMesh(g, M, O.length); m.renderOrder = 4; m.frustumCulled = false; O.forEach((o, i) => { o.lid = [m, i]; }); this.group.add(m); this.lids.push(m); }
  }
  /** White water behind whatever moves. */
  _wakes() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 256; const x = c.getContext('2d'), R = rng(8); x.clearRect(0, 0, 128, 256);
    for (const s of [-1, 1]) for (let i = 0; i < 260; i++) { const t = i / 260, a = (1 - t) ** 1.6 * .8, w = 2 + t * 9, px = 64 + s * (5 + t * 50) + (R() - .5) * w; x.fillStyle = `rgba(255,255,255,${(a * (.25 + R() * .5)).toFixed(3)})`; x.beginPath(); x.ellipse(px, 6 + t * 246, 1.5 + R() * w * .6, 2 + R() * 6, s * .25, 0, 7); x.fill(); }
    for (let i = 0; i < 300; i++) { const t = R() ** 1.7, a = (1 - t) ** 2 * .7; x.fillStyle = `rgba(255,255,255,${(a * R()).toFixed(3)})`; x.beginPath(); x.ellipse(64 + (R() - .5) * (9 + t * 26), 4 + t * 230, 1 + R() * 3, 2 + R() * 5, 0, 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const O = this.list.filter((o) => o.course), g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -.5); /* the top of the picture is at the stern */ const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 + g.attributes.position.getZ(i)); // (z 0 = stern → top row)
    const m = this.wakes = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: .8, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), O.length); m.renderOrder = 6; m.frustumCulled = false; O.forEach((o, i) => { o.wake = i; }); this.group.add(m);
  }

  /** The jetty: a gangway down from the promenade, a long walk of planks and a finger beside every berth. */
  _marina(mat) {
    const k = new Kit(), J = JETTY, n = 9, len = J.x2 - J.x1, Z = CITY_Z; for (let i = 0; i < n; i++) { const a = J.x1 + len * i / n, b = J.x1 + len * (i + 1) / n; k.box((a + b) / 2, DECK - .16, J.z, b - a - .02, .16, J.hw * 2, WOOD, { b: .02 }); }
    for (const s of [-1, 1]) k.box((J.x1 + J.x2) / 2, DECK - .42, J.z + s * (J.hw - .1), len, .26, .16, DARK, { b: 0 });
    for (const x of J.fingers) { for (const s of [-1, 1]) { k.box(x, DECK - .14, J.z + s * (J.hw + J.len / 2), 1.0, .14, J.len, WOOD, { b: .02 }); this.colliders.push({ x, z: J.z + s * (J.hw + J.len / 2) + Z, ux: 1, uz: 0, hx: .5, hz: J.len / 2, top: DECK, base: DECK - 2, jetty: true }); for (const q of [J.hw + .5, J.hw + J.len - .3]) k.cyl(x + .58, WATER_Y - 3, J.z + s * q, .13, 4.3, DARK, { seg: 8, bev: .05 }); for (const q of [2.6, 5.6]) k.box(x - .3, DECK, J.z + s * (J.hw + q), .1, .09, .3, IRON, { b: .02 }); } }
    for (let x = J.x1 + 3; x < J.x2; x += 8.4) for (const s of [-1, 1]) k.cyl(x, WATER_Y - 3, J.z + s * (J.hw + .1), .15, 4.5, DARK, { seg: 8, bev: .05 });
    this.colliders.push({ x: (J.x1 + J.x2) / 2, z: J.z + Z, ux: 1, uz: 0, hx: len / 2, hz: J.hw, top: DECK, base: DECK - 2, jetty: true });
    // gangway with handrails, and a gate post on each side of the gap in the railing
    const y0 = CURB, y1 = DECK, w = 1.0, at = (x, y, z) => [x, y, z], G = (x) => y0 + (y1 - y0) * (x - J.x0) / (J.x1 + .35 - J.x0); k.quad(at(J.x0 - .1, y0 + .01, J.z + w), at(J.x1 + .35, y1 + .03, J.z + w), at(J.x1 + .35, y1 + .03, J.z - w), at(J.x0 - .1, y0 + .01, J.z - w), WOOD); k.quad(at(J.x0, y0 - .14, J.z - w), at(J.x1 + .35, y1 - .1, J.z - w), at(J.x1 + .35, y1 - .1, J.z + w), at(J.x0, y0 - .14, J.z + w), DARK, .6);
    for (const s of [-1, 1]) { const z = J.z + s * w; for (const h of [.55, 1.02]) k.tube([at(J.x0, y0 + h, z), at(J.x1 + .3, y1 + h, z)], .025, IRON, { seg: 5 }); for (let i = 0; i <= 4; i++) { const x = J.x0 + (J.x1 + .3 - J.x0) * i / 4; k.tube([at(x, G(x) - .05, z), at(x, G(x) + 1.02, z)], .022, IRON, { seg: 5 }); } this.colliders.push({ x: (J.x0 + J.x1) / 2, z: z + s * .04 + Z, ux: 1, uz: 0, hx: (J.x1 - J.x0) / 2, hz: .05, top: y0 + 1, rail: true }); k.box(J.x0 - .35, CURB, J.z + s * J.gate, .16, 1.35, .16, IRON, { b: .03 }); k.ball(J.x0 - .35, CURB + 1.42, J.z + s * J.gate, .1, IRON); }
    this.lamps = []; for (const x of [250.5, 268, 285.6]) { k.cyl(x, DECK, J.z + 1.08, .05, 2.6, IRON, { seg: 6 }); k.box(x, DECK + 2.55, J.z + .8, .16, .1, .7, IRON, { b: .03 }); this.lamps.push({ x, y: DECK + 2.5, z: J.z + .52, h: 2.5, r: 4.6, k: .75, size: .5 }); } // small lamps
    const m = new THREE.Mesh(k.build(), mat); m.name = 'marina'; m.castShadow = true; m.receiveShadow = true; this.group.add(m);
  }
  /** Ground made by the gangway, or undefined. */
  heightAt(x, z, y) { const J = JETTY; if (x < J.x0 || x > J.x1 + .3 || Math.abs(z - J.z) > 1.0) return undefined; const h = CURB + (DECK - CURB) * (x - J.x0) / (J.x1 + .35 - J.x0); return y === undefined || y > h - .7 ? h : undefined; }

  /** A small cargo ship loading under the western crane. */
  _ship(mat) {
    const k = new Kit(), X = -128, LEN = 33, B = 5.4, D = WATER_Y + 4.5, Zc = QUAY_Z - 7.1; k.push(X, 0, Zc);
    const half = (u) => B * (u > .55 ? Math.max(.02, 1 - ((u - .55) / .45) ** 2.2) : u < -.8 ? 1 - ((-u - .8) / .2) ** 2 * .22 : 1), top = (u) => D + (u > .5 ? ((u - .5) / .5) ** 1.6 * 1.7 : 0), N = 18, S = []; for (let i = 0; i <= N; i++) S.push(-1 + 2 * i / N);
    const pt = (u, s, y, f) => [u * LEN + (u > .5 ? (u - .5) * 2 * f * 2.6 : 0), y, s * half(u) * (.86 + .14 * f)], rows = (u) => [[WATER_Y - 1.6, .0], [WATER_Y + .35, .35], [WATER_Y + .55, .4], [top(u) - .02, 1], [top(u) + (u > .5 ? .9 : .45), 1.04]], col = [RUST, RUST, NAVY, NAVY];
    for (let i = 0; i < N; i++) for (let j = 0; j < 4; j++) for (const s of [-1, 1]) { const [a, b] = [S[i], S[i + 1]], A = rows(a), C = rows(b), p = [pt(a, s, ...A[j]), pt(b, s, ...C[j]), pt(b, s, ...C[j + 1]), pt(a, s, ...A[j + 1])]; k.quad(...(s > 0 ? p : [p[1], p[0], p[3], p[2]]), j === 1 ? WHITE : col[j]); if (j === 3) k.quad(...(s > 0 ? [p[1], p[0], p[3], p[2]] : p), NAVY, .8); }
    for (let i = 0; i < N; i++) { const a = S[i], b = S[i + 1]; k.quad([a * LEN, top(a), half(a)], [b * LEN, top(b), half(b)], [b * LEN, top(b), -half(b)], [a * LEN, top(a), -half(a)], [L.metal, [.34, .16, .13], 1]); } { const r = rows(-1); for (let j = 0; j < 4; j++) k.quad(pt(-1, -1, ...r[j]), pt(-1, 1, ...r[j]), pt(-1, 1, ...r[j + 1]), pt(-1, -1, ...r[j + 1]), j === 1 ? WHITE : col[j]); }
    // the bridge house aft, funnel, mast, lifeboats
    let y = D; for (const [w, h, d, x] of [[9, 2.7, 9.4, -26], [8, 2.6, 8.6, -26.4], [6.4, 2.6, 7.8, -26.2]]) { k.box(x, y, 0, w, h, d, WHITE, { b: .06 }); for (const s of [-1, 1]) for (let q = -d / 2 + 1; q < d / 2 - .6; q += 1.7) k.quad(...((v) => (s > 0 ? v : [v[1], v[0], v[3], v[2]]))([[x + s * (w / 2 + .02), y + 1.1, q + .8], [x + s * (w / 2 + .02), y + 1.1, q], [x + s * (w / 2 + .02), y + 1.95, q], [x + s * (w / 2 + .02), y + 1.95, q + .8]]), GLASS); for (const s of [-1, 1]) for (let q = -w / 2 + .9; q < w / 2 - .9; q += 1.7) k.quad(...((v) => (s < 0 ? v : [v[1], v[0], v[3], v[2]]))([[x + q + .8, y + 1.1, s * (d / 2 + .02)], [x + q, y + 1.1, s * (d / 2 + .02)], [x + q, y + 1.95, s * (d / 2 + .02)], [x + q + .8, y + 1.95, s * (d / 2 + .02)]]), GLASS); y += h; }
    k.box(-26, y, 0, 6.8, .2, 10.6, WHITE, { b: .05 }); k.box(-25, y + .2, 0, 4, 1.9, 6.6, WHITE, { b: .08 }); k.quad([-22.98, y + .95, 3.1], [-22.98, y + .95, -3.1], [-22.98, y + 1.8, -3.1], [-22.98, y + 1.8, 3.1], GLASS); k.box(-29, y, 0, 2.2, 3.4, 2.4, RUST, { b: .2 }); k.box(-29, y + 2.4, 0, 2.3, .6, 2.5, WHITE, { b: .05 }); k.tube([[-25, y + 2, 0], [-25, y + 7.5, 0]], .1, WHITE, { seg: 6 }); k.tube([[-25, y + 5.6, -1.6], [-25, y + 5.6, 1.6]], .05, WHITE, { seg: 5 });
    for (const s of [-1, 1]) { k.push(-25.6, D + 3.5, s * 5.5, 0, 0, Math.PI / 2, 1); k.lathe(0, 0, 0, [[0, -1.9], [.55, -1.4], [.72, 0], [.55, 1.4], [0, 1.9]], [L.metal, [.90, .42, .14], 1.4], { seg: 8 }); k.pop(); }
    // containers in rows on the hatches
    const R = rng(33), C = [[.72, .20, .16], [.20, .38, .60], [.24, .46, .36], [.86, .47, .18], [.62, .64, .66], [.88, .84, .74], [.43, .15, .14]]; for (let b = 0; b < 5; b++) for (let c = 0; c < 4; c++) { const n = b === 2 ? 1 + (c < 2 ? 1 : 0) : 1 + Math.floor(R() * 1.9); for (let h = 0; h < n; h++) k.box(-16 + b * 7.1 + .1, D + .25 + h * 2.62, -3.75 + c * 2.5, 6.06, 2.59, 2.42, [L.corr, C[Math.floor(R() * C.length)]], { b: .04 }); }
    for (const x of [20, 24.5]) k.box(x, top(x / LEN), 0, 1.6, .9, 2.4, IRON, { b: .1 }); k.tube([[27, top(.82), 0], [27, top(.82) + 6, 0]], .12, WHITE, { seg: 6 }); k.pop();
    for (const [x, s] of [[-28, -1], [-12, 1], [12, -1], [27, 1]]) k.tube([[X + x, D + .3, Zc + 4.6], [X + x + s * 3, CURB + .4, QUAY_Z + .9]], .035, [L.plaster, [.55, .47, .33]], { seg: 4 }); // ropes to the bollards
    const m = new THREE.Mesh(k.build(), mat); m.name = 'ship'; m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    this.colliders.push({ x: X, z: Zc + CITY_Z, ux: 1, uz: 0, hx: LEN * .92, hz: B, top: D, base: WATER_Y - 2 }, { x: X - 26, z: Zc + CITY_Z, ux: 1, uz: 0, hx: 4.6, hz: 4.7, top: D + 7.9 }); this.blockers.push({ x: X, z: Zc + CITY_Z, ux: 1, uz: 0, hx: LEN * .92, hz: B, h: D });
  }

  update(dt, t, cx, cz, land) {
    const bm = this.mesh; for (const o of this.list) {
      if (o.course) { // under way
        o.u = (o.u + o.v * dt / o.course.len) % 1; o.course.c.getPointAt(o.u, _v); o.course.c.getTangentAt(o.u, _t); o.x = _v.x; o.z = _v.z; o.yaw = Math.atan2(_t.x, _t.z);
      } else if (o.moored && !o.lake && Math.hypot(o.x - cx, o.z - cz) > 260) { if (o.set) continue; } // still, far away
      const a = t * .9 + o.ph, k = o.bob || (o.course ? 1.2 : .5), y = (o.lake ? -.35 : WATER_Y) + Math.sin(a) * .06 * k; o.set = true;
      _e.set(Math.sin(a * .83 + 1) * .022 * k, o.yaw, Math.sin(a * 1.13) * .03 * k + (o.sail ? -.15 : 0), 'YXZ'); _q.setFromEuler(_e); _m.compose(_p.set(o.x, y, o.z), _q, _s); bm.setMatrixAt(o.id, _m); if (o.lid) { o.lid[0].setMatrixAt(o.lid[1], _m); o.lid[0].instanceMatrix.needsUpdate = true; }
      if (o.wake !== undefined) { const L = o.sail ? 11 : 17, W = o.sail ? 4.4 : 7.5, b = o.sail ? 3.2 : 4.6; _e.set(0, o.yaw, 0); _q.setFromEuler(_e); _m.compose(_p.set(o.x - Math.sin(o.yaw) * (b - 2.2), WATER_Y + .05, o.z - Math.cos(o.yaw) * (b - 2.2)), _q, _s.set(W, 1, L)); this.wakes.setMatrixAt(o.wake, _m); this.wakes.instanceMatrix.needsUpdate = true; _s.set(1, 1, 1); }
    }
  }
}
