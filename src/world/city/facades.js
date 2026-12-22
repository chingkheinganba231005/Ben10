// Generated mid-rise buildings: brick and plaster fronts with recessed windows, sills, lintels and cornices, shopfronts
// with awnings, stoops, fire escapes, loading bays and dressed rooftops. Each building is one geometry for the walls and
// one for the glass; both exist in a detailed and a light version for the distance.
import * as THREE from 'three';
import { rng } from './plan.js';

/** Layers of the facade texture array and the size of one tile in metres. */
export const L = { red: 0, orange: 1, brown: 2, pale: 3, dark: 4, paint: 5, plaster: 6, stucco: 7, concrete: 8, ashlar: 9, corr: 10, planks: 11, roof: 12, slate: 13, clay: 14, rust: 15, metal: 16, cloth: 17 };
export const T = [1.35, 1.6, 1.4, 2.1, 1.75, 1.4, 3, 3.4, 3.8, 2.7, 2.2, 1.7, 4, 2.6, 2.4, 2.6, 1.5, .6];
export const C = {
  white: [.94, .93, .90], cream: [.93, .88, .76], butter: [.93, .84, .60], rose: [.86, .67, .61], sage: [.67, .74, .63], sky: [.67, .76, .83], grey: [.74, .74, .73], warm: [.88, .83, .75],
  terra: [.77, .48, .38], ochre: [.84, .66, .40], teal: [.40, .60, .60], navy: [.24, .30, .42], brown: [.48, .35, .27], mauve: [.68, .60, .67], stone: [.80, .76, .69], sand: [.84, .77, .64],
  black: [.13, .13, .13], iron: [.17, .18, .18], green: [.17, .30, .23], wine: [.43, .15, .14], red: [.72, .20, .16], alu: [.62, .64, .66], bronze: [.33, .28, .23], one: [1, 1, 1], roof: [.52, .51, .50], tar: [.36, .36, .37],
  blue: [.20, .38, .60], orange: [.86, .47, .18], forest: [.20, .38, .28], plum: [.36, .20, .34],
};
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export class Geo {
  /** room: the number of points if it's known beforehand (then they're written straight into arrays of that size). */
  constructor(extra, room = 0) {
    this.p = []; this.n = []; this.uv = []; this.x = []; this.i = []; this.v = 0; this.extra = extra; this.dry = false; // dry: only count the points
    if (room) { this.room = room; this.p = new Float32Array(room * 3); this.n = new Int8Array(room * 4); this.uv = new Float32Array(room * 2); this.x = new Uint8Array(room * 4); this.i = new Uint32Array(room * 1.5); }
  }
  get tris() { return this.dry || this.room ? this.v / 2 : this.i.length / 3; }
  build() {
    const g = new THREE.BufferGeometry();
    if (this.room) {
      g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.n, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2)); g.setAttribute('tint', new THREE.BufferAttribute(this.x, 4));
      g.setIndex(new THREE.BufferAttribute(this.i, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.n), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute(this.extra === 4 ? 'room' : 'tint', new THREE.BufferAttribute(this.extra === 4 ? new Float32Array(this.x) : new Uint8Array(this.x), 4));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.i), 1));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}

/** A vertical plane: u along it, v up, w out of it. All building parts are drawn relative to one. */
class Frame {
  constructor(B, ox, oz, ux, uz) { this.B = B; this.ox = ox; this.oz = oz; this.ux = ux; this.uz = uz; this.nx = -uz; this.nz = ux; } // N = U × Y
  // position of (u, v, w)
  X(u, w) { return this.ox + this.ux * u + this.nx * w; }
  Z(u, w) { return this.oz + this.uz * u + this.nz * w; }
  /** Quad through four (u,v,w) points, counter-clockwise from outside; normal given in the frame's (u,v,w). */
  q(a, b, c, d, n, m, k = 1, uvm = 0) {
    const G = this.B.f; if (G.dry) { G.v += 4; return; }
    const l = m[0], col = m[1], t = T[l] * (m[2] || 1), nx = this.ux * n[0] + this.nx * n[2], nz = this.uz * n[0] + this.nz * n[2], b0 = G.v, o = this.B.uo;
    if (G.room) {
      const r = Math.min(255, col[0] * k * 255), g = Math.min(255, col[1] * k * 255), e = Math.min(255, col[2] * k * 255); let v = b0;
      for (const p of [a, b, c, d]) { const i = v * 3, j = v * 4, h = v * 2; G.p[i] = this.X(p[0], p[2]); G.p[i + 1] = p[1]; G.p[i + 2] = this.Z(p[0], p[2]); G.n[j] = nx * 127; G.n[j + 1] = n[1] * 127; G.n[j + 2] = nz * 127; G.uv[h] = (uvm === 1 ? p[2] : p[0]) / t + o; G.uv[h + 1] = (uvm === 2 ? p[2] : p[1]) / t; G.x[j] = r; G.x[j + 1] = g; G.x[j + 2] = e; G.x[j + 3] = l; v++; }
      const i = b0 * 1.5; G.i[i] = G.i[i + 3] = b0; G.i[i + 1] = b0 + 1; G.i[i + 2] = G.i[i + 4] = b0 + 2; G.i[i + 5] = b0 + 3; G.v = v; return;
    }
    for (const p of [a, b, c, d]) {
      G.p.push(this.X(p[0], p[2]), p[1], this.Z(p[0], p[2])); G.n.push(nx * 127, n[1] * 127, nz * 127, 0);
      const U = uvm === 0 ? p[0] : uvm === 1 ? p[2] : p[0], V = uvm === 2 ? p[2] : p[1];
      G.uv.push(U / t + o, V / t); G.x.push(Math.min(255, col[0] * k * 255), Math.min(255, col[1] * k * 255), Math.min(255, col[2] * k * 255), l); G.v++;
    }
    G.i.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  }
  front(u0, v0, u1, v1, w, m, k) { if (u1 - u0 < 1e-3 || v1 - v0 < 1e-3) return; this.q([u0, v0, w], [u1, v0, w], [u1, v1, w], [u0, v1, w], [0, 0, 1], m, k); }
  /** Box from w0 (back) out to w1; faces: string of f,l,r,t,b to include. */
  box(u0, v0, u1, v1, w0, w1, m, faces = 'flrtb', k = 1) {
    if (faces.includes('f')) this.q([u0, v0, w1], [u1, v0, w1], [u1, v1, w1], [u0, v1, w1], [0, 0, 1], m, k);
    if (faces.includes('r')) this.q([u1, v0, w1], [u1, v0, w0], [u1, v1, w0], [u1, v1, w1], [1, 0, 0], m, k, 1);
    if (faces.includes('l')) this.q([u0, v0, w0], [u0, v0, w1], [u0, v1, w1], [u0, v1, w0], [-1, 0, 0], m, k, 1);
    if (faces.includes('t')) this.q([u0, v1, w1], [u1, v1, w1], [u1, v1, w0], [u0, v1, w0], [0, 1, 0], m, k, 2);
    if (faces.includes('b')) this.q([u0, v0, w0], [u1, v0, w0], [u1, v0, w1], [u0, v0, w1], [0, -1, 0], m, k * .55, 2);
    if (faces.includes('k')) this.q([u1, v0, w0], [u0, v0, w0], [u0, v1, w0], [u1, v1, w0], [0, 0, -1], m, k);
  }
  /** The sides of an opening cut into the wall, from the face (w0) back to w1. */
  hole(u0, v0, u1, v1, w0, w1, m, sill = m) {
    this.q([u0, v0, w0], [u0, v0, w1], [u0, v1, w1], [u0, v1, w0], [1, 0, 0], m, .74, 1); this.q([u1, v0, w1], [u1, v0, w0], [u1, v1, w0], [u1, v1, w1], [-1, 0, 0], m, .74, 1);
    this.q([u0, v1, w1], [u1, v1, w1], [u1, v1, w0], [u0, v1, w0], [0, -1, 0], m, .5, 2); this.q([u0, v0, w0], [u1, v0, w0], [u1, v0, w1], [u0, v0, w1], [0, 1, 0], sill, .85, 2);
  }
  /** Pane of glass; room = [width, height, depth, seed]: the interior seen through it. ou/ov: the pane's corner in the room. */
  glass(u0, v0, u1, v1, w, room, ou = 0, ov = 0) {
    const G = this.B.g, b0 = G.v;
    for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) { G.p.push(this.X(u, w), v, this.Z(u, w)); G.n.push(this.nx * 127, 0, this.nz * 127, 0); G.uv.push(u - u0 + ou, v - v0 + ov); G.x.push(...room); G.v++; }
    G.i.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  }
  sub(u, w) { return new Frame(this.B, this.X(u, w), this.Z(u, w), this.ux, this.uz); }
  /** A frame turned 90° around the vertical at (u, w): its wall runs along this frame's w axis. side +1 faces +u. */
  side(u, w, s) { return s > 0 ? new Frame(this.B, this.X(u, w), this.Z(u, w), -this.nx, -this.nz) : new Frame(this.B, this.X(u, w), this.Z(u, w), this.nx, this.nz); }
}

export class Building {
  constructor(seed, lo = false) { this.r = rng(seed); this.r2 = rng(seed ^ 0x5bd1e995); /* small details: kept apart so both versions match */ this.f = new Geo(1); this.g = new Geo(4); this.lo = lo; this.signs = []; this.doors = []; this.uo = Math.floor(this.r() * 8) / 8; this.party = [[L.brown, [.95, .92, .90]], [L.pale, [.86, .82, .78]], [L.orange, [.86, .80, .76]], [L.dark, [1, .97, .94]]][Math.floor(this.r() * 4)]; this.h = 0; this.seed = seed; }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
  chance(p) { return this.r() < p; }
  range(a, b) { return a + (b - a) * this.r(); }
  frames(w, d) {
    const S = { front: new Frame(this, -w / 2, 0, 1, 0), right: new Frame(this, w / 2, 0, 0, -1), back: new Frame(this, w / 2, -d, -1, 0), left: new Frame(this, -w / 2, -d, 0, 1) }; S.right.name = 'right'; S.left.name = 'left'; return S;
  }
  room(W, H, D, kind = 0) { /* kinds from 4 up: shops by trade */ return [W, H, D, Math.floor(this.r2() * 97) + kind * 100 + .5]; } // kind 0 home, 1 office, 2 shop, 3 lobby
}

// ------------------------------------------------------------------ parts
/** Wall with a grid of openings: cols [[u0,u1]…], rows [[v0,v1]…]. */
function gridWall(F, u0, u1, v0, v1, cols, rows, m, w = 0) {
  if (F.B.lo || !cols.length || !rows.length) { F.front(u0, v0, u1, v1, w, m); return; }
  let u = u0; for (const c of [...cols, [u1, u1]]) { F.front(u, v0, c[0], v1, w, m); u = c[1]; }
  for (const c of cols) { let v = v0; for (const r of [...rows, [v1, v1]]) { F.front(c[0], v, c[1], r[0], w, m); v = r[1]; } }
}
/** Sash or casement window set back in its opening. */
function win(F, u0, v0, u1, v1, o) {
  const B = F.B, W = u1 - u0, H = v1 - v0, room = o.room || B.room(W + 1.6, H + 1.1, 4.2, o.kind || 0), ou = .8, ov = o.kind === 1 ? .7 : .85;
  if (B.lo) { F.glass(u0, v0, u1, v1, .03, room, ou, ov); return; }
  const d = o.d ?? .2, fr = [L.plaster, o.fr || C.white], fw = o.fw ?? .065;
  F.hole(u0, v0, u1, v1, 0, -d, o.wall || [L.plaster, C.stone], o.sillm);
  F.glass(u0, v0, u1, v1, -d, room, ou, ov);
  const z = -d + .035;
  F.front(u0, v0, u0 + fw, v1, z, fr); F.front(u1 - fw, v0, u1, v1, z, fr); F.front(u0 + fw, v1 - fw, u1 - fw, v1, z, fr); F.front(u0 + fw, v0, u1 - fw, v0 + fw * 1.3, z, fr);
  for (let i = 1; i <= (o.mv || 0); i++) { const u = u0 + W * i / (o.mv + 1); F.front(u - fw * .35, v0 + fw, u + fw * .35, v1 - fw, z + .004, fr); }
  for (const k of o.mh || []) F.front(u0 + fw, v0 + H * k - fw * .4, u1 - fw, v0 + H * k + fw * .4, z + .012, fr, .95);
  if (o.sill) F.box(u0 - .09, v0 - .13, u1 + .09, v0, 0, .11, o.sill, 'flrtb');
  if (o.lin) F.box(u0 - .12, v1, u1 + .12, v1 + (o.linh || .24), 0, o.linw || .05, o.lin, 'flrtb');
  if (o.key) F.box((u0 + u1) / 2 - .11, v1 - .02, (u0 + u1) / 2 + .11, v1 + .32, .04, .1, o.lin || o.sill, 'flrb');
  if (o.ac) { F.box(u0 + W * .22, v0 + .03, u0 + W * .78, v0 + .42, -d, .3, [L.plaster, C.grey], 'flrtb', .95); for (let i = 0; i < 4; i++) F.front(u0 + W * .27, v0 + .09 + i * .08, u0 + W * .73, v0 + .12 + i * .08, .305, [L.plaster, C.black], .9); }
  if (o.shut) for (const s of [-1, 1]) { const a = s < 0 ? u0 - W * .5 - .04 : u1 + .04, b = a + W * .5; F.box(a, v0, b, v1, 0, .05, [L.planks, o.shut, .5], 'flrtb'); }
  if (o.box) { F.box(u0 + .02, v0 - .02, u1 - .02, v0 + .2, .02, .27, [L.planks, C.brown, .5], 'flrt'); for (let i = 0; i < 5; i++) { const a = u0 + .1 + (W - .3) * i / 5; F.box(a, v0 + .16, a + .22, v0 + .34 + (i % 2) * .08, .06, .26, [L.stucco, i % 2 ? [.45, .62, .28] : B.flower], 'flrt'); } }
}
/** Stepped cornice across the top of a wall, with brackets. */
function cornice(F, u0, u1, v, h, out, m, { brackets = 0, ends = 'lr', dentils = false } = {}) {
  const lo = F.B.lo, e0 = ends.includes('l') ? out : 0, e1 = ends.includes('r') ? out : 0;
  F.box(u0 - e0, v + h * .62, u1 + e1, v + h, -.05, out, m, 'flrtb'); if (lo) return;
  F.box(u0 - e0 * .72, v + h * .40, u1 + e1 * .72, v + h * .62, 0, out * .72, m, 'flrb', .94); F.box(u0 - e0 * .22, v, u1 + e1 * .22, v + h * .40, 0, out * .2, m, 'flrb', .97);
  F.box(u0 - e0 * .3, v - h * .12, u1 + e1 * .3, v, 0, out * .3, m, 'flrtb');
  if (brackets) { const n = Math.max(2, Math.round((u1 - u0) / brackets)); for (let i = 0; i <= n; i++) { const c = u0 + .12 + (u1 - u0 - .24) * i / n; F.box(c - .09, v + h * .02, c + .09, v + h * .41, 0, out * .62, m, 'flrb', .9); F.box(c - .07, v - h * .16, c + .07, v + h * .02, 0, out * .34, m, 'flrb', .86); } }
  if (dentils) { const n = Math.round((u1 - u0) / .34); for (let i = 0; i < n; i++) { const c = u0 + (i + .5) * (u1 - u0) / n; F.box(c - .08, v + h * .24, c + .08, v + h * .40, 0, out * .42, m, 'flrb', .92); } }
}
const band = (F, u0, u1, v, h, out, m) => { if (!F.B.lo) F.box(u0, v, u1, v + h, 0, out, m, 'flrtb'); };
/** Fabric awning with stripes and a scalloped valance. */
function awning(F, u0, u1, v, out, drop, c0, c1) {
  const n = Math.max(3, Math.round((u1 - u0) / (F.B.lo ? 1.4 : .42))), s = (u1 - u0) / n, nl = Math.hypot(out, drop), nv = out / nl, nw = drop / nl;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * s, b = a + s, m = [L.cloth, i % 2 ? c1 : c0];
    F.q([a, v - drop, out], [b, v - drop, out], [b, v, .02], [a, v, .02], [0, nv, nw], m, 1.04, 0);
    F.q([a, v, .015], [b, v, .015], [b, v - drop - .01, out - .01], [a, v - drop - .01, out - .01], [0, -nv, -nw], m, .5, 0);
    if (F.B.lo) { F.front(a, v - drop - .22, b, v - drop, out, m, .95); continue; }
    const vb = v - drop - .16, mid = (a + b) / 2; // scallop: two slanted halves
    F.q([a, vb, out], [mid, vb - .09, out], [mid, v - drop, out], [a, v - drop, out], [0, 0, 1], m, .95); F.q([mid, vb - .09, out], [b, vb, out], [b, v - drop, out], [mid, v - drop, out], [0, 0, 1], m, .95);
  }
  if (F.B.lo) return;
  for (const [u, e] of [[u0, -1], [u1, 1]]) { const p = [[u, v - drop, 0], [u, v - drop, out], [u, v, .02], [u, v - drop * .5, 0]]; if (e > 0) p.reverse(); F.q(...p, [e, 0, 0], [L.cloth, c0], .85, 1); }
}
/** Panelled or glazed door in a recess. */
function door(F, u0, v0, u1, v1, d, c, { glass = .5, transom = .45, surround = null, room } = {}) {
  const B = F.B, m = [L.planks, c, .7]; B.doors.push({ F, u: (u0 + u1) / 2, W: u1 - u0, y: v0 });
  if (B.lo) { F.front(u0, v0, u1, v1, .02, m, .9); return; }
  F.hole(u0, v0, u1, v1, 0, -d, surround || [L.plaster, C.white], [L.concrete, C.grey]);
  const top = v1 - transom, w = -d; if (transom) { F.glass(u0, top + .06, u1, v1, w, room || B.room(3, 3.2, 5, 3), .5, 2.2); F.front(u0, top, u1, top + .06, w + .02, m, 1.05); }
  F.front(u0, v0, u1, top, w, m); const W = u1 - u0, H = top - v0, i = .13;
  if (glass) F.glass(u0 + i, v0 + H * (1 - glass) - .05, u1 - i, top - i, w + .012, room || B.room(3, 3.2, 5, 3), .5, 1);
  const pb = glass ? v0 + H * (1 - glass) - .17 : v0 + H * .46; F.box(u0 + i, v0 + .16, u1 - i, pb, w, w + .025, m, 'flrtb', 1.08); if (!glass) F.box(u0 + i, pb + .1, u1 - i, top - i, w, w + .025, m, 'flrtb', 1.08);
  F.box(u1 - .13, v0 + 1.0, u1 - .08, v0 + 1.14, w, w + .07, [L.metal, C.ochre], 'flrtb');
}
/** Iron railing between two points of a frame. */
function rail(F, u0, u1, v0, w, h = 1, { step = .14, c = C.iron, slope = 0 } = {}) {
  const m = [L.metal, c], L0 = u1 - u0; if (F.B.lo) return;
  const bar = (a, va, b, vb, t) => F.q([a, va, w], [b, vb, w], [b, vb + t, w], [a, va + t, w], [0, 0, 1], m), bk = (a, va, b, vb, t) => F.q([b, vb, w], [a, va, w], [a, va + t, w], [b, vb + t, w], [0, 0, -1], m);
  for (const [y, t] of [[h - .05, .05], [.1, .035]]) { bar(u0, v0 + y, u1, v0 + slope + y, t); bk(u0, v0 + y, u1, v0 + slope + y, t); }
  F.q([u0, v0 + h, w + .02], [u1, v0 + slope + h, w + .02], [u1, v0 + slope + h, w - .02], [u0, v0 + h, w - .02], [0, 1, 0], m, 1.2, 2);
  const n = Math.max(1, Math.round(L0 / step)); for (let i = 0; i <= n; i++) { const u = u0 + L0 * i / n, v = v0 + slope * i / n, t = i % 6 === 0 ? .022 : .011; bar(u - t, v, u + t, v, h - .03); bk(u - t, v, u + t, v, h - .03); }
}
/** What the shops sell, as often as there are names for it (signs.js): 2 goods on shelves, 4 food, 5 clothes, 6 laundry, 7 salon, 8 greengrocer, 9 showroom, 10 florist. */
const TRADES = [[2, 18], [4, 25], [5, 12], [6, 2], [7, 3], [8, 4], [9, 15], [10, 2]].flatMap(([k, n]) => Array(n).fill(k));
/** Ground-floor shop: end piers, stall riser, big panes with a transom, recessed door, sign board, optional awning. */
function shopfront(F, u0, u1, v0, top, o = {}) {
  const B = F.B, c = o.c || B.pick([C.green, C.black, C.navy, C.wine, C.white, C.teal, C.bronze, C.forest, C.plum, C.blue]), m = [L.planks, c, .8], pl = [L.plaster, c], W = u1 - u0, d = .32;
  const trade = TRADES[Math.floor(B.r2() * TRADES.length)], sb = top - .95, room = B.room(Math.max(5, W), sb - v0 + .3, 7, trade), pier = .3, a = u0 + pier, b = u1 - pier;
  F.box(u0, v0, a, top - .1, 0, .1, pl, 'flrt'); F.box(b, v0, u1, top - .1, 0, .1, pl, 'flrt');
  F.box(a, sb, b, top - .1, 0, .09, pl, 'fb'); F.box(u0 - .04, top - .1, u1 + .04, top + .06, 0, .24, pl, 'flrtb', 1.05);
  if (!B.lo) { F.box(u0 + .05, v0 + .15, a - .05, v0 + 1.1, .1, .125, pl, 'flrtb', 1.12); F.box(b + .05, v0 + .15, u1 - .05, v0 + 1.1, .1, .125, pl, 'flrtb', 1.12); }
  B.signs.push({ F, u: (u0 + u1) / 2, v: (sb + top - .1) / 2, w: .105, W: Math.min(W - .8, 6.4), H: .66, id: o.sign ?? null, bg: c, span: W, trade });
  const dw = 1.05, dn = o.door ?? B.pick([0, .5, 1]), du = a + (b - a - dw - .5) * dn + .25, dk = v0 + .02, rise = o.rise ?? .48;
  const panes = (x0, x1) => {
    const n = Math.max(1, Math.round((x1 - x0) / 1.7)), z = -d + .05, tr = sb - .62;
    F.box(x0, v0, x1, v0 + rise, -d, -.06, m, 'ft'); if (!B.lo) F.box(x0 + .1, v0 + .1, x1 - .1, v0 + rise - .08, -.06, -.035, m, 'flrtb', 1.14);
    F.glass(x0, v0 + rise, x1, sb, B.lo ? -.02 : -d, room, x0 - u0, rise);
    if (B.lo) return;
    for (let i = 0; i <= n; i++) { const u = x0 + (x1 - x0) * i / n; F.box(Math.max(x0, u - .04), v0 + rise, Math.min(x1, u + .04), sb, -d, z + .03, pl, 'flr'); }
    F.box(x0, tr, x1, tr + .07, -d, z + .035, pl, 'ftb');
  };
  // side and top of the whole recess
  if (!B.lo) { F.q([a, v0, 0], [a, v0, -d], [a, sb, -d], [a, sb, 0], [1, 0, 0], pl, .7, 1); F.q([b, v0, -d], [b, v0, 0], [b, sb, 0], [b, sb, -d], [-1, 0, 0], pl, .7, 1); F.q([a, sb, -d], [b, sb, -d], [b, sb, 0], [a, sb, 0], [0, -1, 0], pl, .45, 2); }
  if (du - a > .5) panes(a, du); if (b - du - dw > .5) panes(du + dw, b);
  // door set deeper, tiled threshold
  const D = B.lo ? .02 : 1.0;
  if (!B.lo) { F.box(du, v0, du + dw, dk, -D, 0, [L.ashlar, C.grey, .3], 'ft'); F.q([du, v0, 0], [du, v0, -D], [du, sb, -D], [du, sb, 0], [1, 0, 0], pl, .55, 1); F.q([du + dw, v0, -D], [du + dw, v0, 0], [du + dw, sb, 0], [du + dw, sb, -D], [-1, 0, 0], pl, .55, 1); F.q([du, sb, -D], [du + dw, sb, -D], [du + dw, sb, 0], [du, sb, 0], [0, -1, 0], pl, .4, 2); }
  B.doors.push({ F, u: du + dw / 2, W: dw });
  const G = F.sub(0, -D); G.front(du, dk, du + dw, sb, 0, m, .9); G.glass(du + .12, dk + .5, du + dw - .12, dk + 2.15, .012, room, du - u0, .7); G.glass(du + .05, dk + 2.35, du + dw - .05, sb - .06, .012, room, du - u0, 2.4);
  if (!B.lo) G.box(du + dw - .2, dk + .95, du + dw - .15, dk + 1.35, .01, .08, [L.metal, C.ochre], 'flrtb');
  const aw = o.awn ?? B.chance(.55); if (aw) awning(F, a - .05, b + .05, sb + .02, B.range(1.0, 1.45), .55, o.a0 || c, o.a1 || B.pick([C.white, C.cream, C.white]));
  else if (!B.lo) for (const k of [.25, .75]) { const u = u0 + W * k; F.box(u - .02, top - .06, u + .02, top + .3, .24, .28, [L.metal, C.iron], 'flrtb'); F.box(u - .11, top + .2, u + .11, top + .3, .28, .55, [L.metal, C.iron], 'flrtb'); }
}
/** Roller shutter / garage or loading door. */
function shutter(F, u0, v0, u1, v1, c, d = .25) {
  if (F.B.lo) { F.front(u0, v0, u1, v1, .02, [L.corr, c], .85); return; }
  F.hole(u0, v0, u1, v1, 0, -d, [L.concrete, C.grey]); F.front(u0, v0, u1, v1, -d, [L.corr, c, .5], .95); F.box(u0, v1 - .35, u1, v1, -d, -.02, [L.metal, c], 'fb', .9); F.box(u0, v0, u1, v0 + .1, -d, -d + .05, [L.metal, C.iron], 'ft');
}
/** Iron fire escape down the front: landings with railings, ladders between them. */
function fireEscape(F, u, w, floors) {
  if (F.B.lo || floors.length < 2) return; const m = [L.metal, [.20, .19, .18]], out = 1.05;
  floors.forEach((v, i) => {
    F.box(u, v - .1, u + w, v - .03, .05, out, m, 'flrtb'); rail(F, u, u + w, v - .03, out, .95, { step: .2, c: [.20, .19, .18] });
    for (const [s, uu] of [[-1, u], [1, u + w]]) rail(F.side(uu, s < 0 ? 0.05 : out, s), 0, out - .05, v - .03, 0, .95, { step: .2, c: [.20, .19, .18] });
    for (const uu of [u + .1, u + w - .14]) F.q([uu, v - .55, .02], [uu + .05, v - .55, .02], [uu + .05, v - .1, out * .8], [uu, v - .1, out * .8], [0, -.8, .6], m, .7);
    if (i) { // ladder from the landing below
      const v0 = floors[i - 1] - .03, up = v - v0, a = i % 2 ? u + .25 : u + w - .25, b = i % 2 ? u + w - .55 : u + .55, du = (b - a), n = 11;
      for (const z of [.42, .78]) { F.q([a, v0, z], [a + .07, v0, z], [b + .07, v0 + up, z], [b, v0 + up, z], [0, 0, 1], m); F.q([a + .07, v0, z], [a, v0, z], [b, v0 + up, z], [b + .07, v0 + up, z], [0, 0, -1], m); }
      for (let k = 1; k < n; k++) { const uu = a + du * k / n, vv = v0 + up * k / n; F.q([uu - .1, vv, .78], [uu + .14, vv, .78], [uu + .14, vv, .42], [uu - .1, vv, .42], [0, 1, 0], m, 1, 2); F.q([uu - .1, vv - .01, .42], [uu + .14, vv - .01, .42], [uu + .14, vv - .01, .78], [uu - .1, vv - .01, .78], [0, -1, 0], m, .5, 2); }
    }
  });
  // drop ladder
  const v = floors[0] - .1, a = u + w * .72; for (const e of [0, .42]) { F.box(a + e, v - 2.1, a + e + .04, v, out - .12, out - .08, m, 'flrk'); } for (let k = 0; k < 7; k++) F.box(a, v - 2 + k * .3, a + .44, v - 1.97 + k * .3, out - .115, out - .085, m, 'ftbk');
}

// ------------------------------------------------------------------ roofs
function flatRoof(B, w, d, h, { par = .75, pt = .28, wall = [L.plaster, C.warm], cope = [L.concrete, C.stone], c = C.roof, stuff = 1, party = '' } = {}) {
  const S = B.frames(w, d), y = h - par, R = S.front;
  R.q([pt, y, -pt], [w - pt, y, -pt], [w - pt, y, -d + pt], [pt, y, -d + pt], [0, 1, 0], [L.roof, c], 1, 2);
  if (!B.lo) for (const [F, len] of [[S.front, w], [S.right, d], [S.back, w], [S.left, d]]) { // inner faces and coping of the parapet
    F.q([len - pt, y, -pt], [pt, y, -pt], [pt, h, -pt], [len - pt, h, -pt], [0, 0, -1], wall, .8); F.box(-.04, h, len + .04, h + .09, -pt - .05, .05, cope, 'flrtb');
    F.q([len + .04, h, -pt - .05], [-.04, h, -pt - .05], [-.04, h + .09, -pt - .05], [len + .04, h + .09, -pt - .05], [0, 0, -1], cope, .9);
  }
  if (!stuff) return; const F = S.front, at = (u, z, a, b, hh, m, t = 'flrtk') => F.box(u, y, u + a, y + hh, -z - b, -z, m, t);
  const n = B.lo ? 1 : Math.min(7, 2 + Math.floor(w * d / 90)); const used = [];
  const spot = (a, b) => { for (let k = 0; k < 14; k++) { const u = B.range(.8, Math.max(.9, w - a - .8)), z = B.range(1.6, Math.max(1.7, d - b - .8)); if (!used.some((q) => u < q[2] + .5 && u + a > q[0] - .5 && z < q[3] + .5 && z + b > q[1] - .5)) { used.push([u, z, u + a, z + b]); return [u, z]; } } return null; };
  if (w > 5 && d > 8) { const p = spot(2.6, 3.2); if (p) { at(p[0], p[1], 2.6, 3.2, 2.7, wall); F.box(p[0] - .1, y + 2.7, p[0] + 2.7, y + 2.85, -p[1] - 3.3, -p[1] + .1, cope, 'flrtk'); if (!B.lo) F.front(p[0] + .8, y, p[0] + 1.7, y + 2.05, -p[1] + .02, [L.metal, B.pick([C.grey, C.wine, C.navy])]); } }
  if (B.lo) return;
  if (w > 7.5 && d > 10 && B.chance(.38)) { const p = spot(3, 3); if (p) tank(F, p[0] + 1.5, -p[1] - 1.5, y, B.range(1.8, 3)); }
  for (let i = 0; i < n; i++) {
    const k = B.r(); if (k < .42) { const a = B.range(1, 1.9), b = B.range(.9, 1.5), hh = B.range(.8, 1.4), p = spot(a, b); if (p) { at(p[0], p[1], a, b, hh, [L.metal, C.grey]); F.box(p[0] + a * .2, y + hh, p[0] + a * .8, y + hh + .06, -p[1] - b * .8, -p[1] - b * .2, [L.metal, C.iron], 'flrtk'); for (let j = 0; j < 4; j++) F.front(p[0] + .12, y + .18 + j * hh * .2, p[0] + a - .12, y + .24 + j * hh * .2, -p[1] + .01, [L.metal, C.black]); } }
    else if (k < .7) { const p = spot(.4, .4); if (p) { at(p[0] + .1, p[1] + .1, .2, .2, .9, [L.metal, C.alu]); F.box(p[0], y + .9, p[0] + .4, y + 1.05, -p[1] - .4, -p[1], [L.metal, C.alu], 'flrtbk'); } }
    else if (k < .86) { const p = spot(1.3, 2.2); if (p) { at(p[0], p[1], 1.3, 2.2, .35, [L.metal, C.grey]); F.q([p[0] + .1, y + .36, -p[1] - .1], [p[0] + 1.2, y + .36, -p[1] - .1], [p[0] + 1.2, y + .36, -p[1] - 2.1], [p[0] + .1, y + .36, -p[1] - 2.1], [0, 1, 0], [L.plaster, [.42, .52, .58]], 1, 2); } }
    else { const p = spot(1, 1); if (p) { const u = p[0] + .5, z = -p[1] - .5; F.box(u - .02, y, u + .02, y + 2.6, z - .02, z + .02, [L.metal, C.alu], 'flrk'); for (const q of [1.7, 2.1, 2.5]) F.box(u - .45, y + q, u + .45, y + q + .025, z - .012, z + .012, [L.metal, C.alu], 'ftbk'); } }
  }
}
/** Timber water tank on legs, conical cap. */
function tank(F, u, w, y, legs) {
  const n = 10, r = 1.25, h = 2.3, y0 = y + legs, wood = [L.planks, [.50, .37, .27], .8], P = (a, rr) => [u + Math.cos(a) * rr, w + Math.sin(a) * rr];
  for (const [x, z] of [[-.8, -.8], [.8, -.8], [-.8, .8], [.8, .8]]) F.box(u + x - .06, y, u + x + .06, y0, w + z - .06, w + z + .06, [L.metal, C.iron], 'flrk');
  F.box(u - 1.1, y0 - .12, u + 1.1, y0, w - 1.1, w + 1.1, [L.metal, C.iron], 'flrkb');
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.2832, b = (i + 1) / n * 6.2832, [ua, wa] = P(a, r), [ub, wb] = P(b, r), m = (a + b) / 2, nu = Math.cos(m), nw = Math.sin(m);
    F.q([ub, y0, wb], [ua, y0, wa], [ua, y0 + h, wa], [ub, y0 + h, wb], [nu, 0, nw], wood, 1, Math.abs(nu) > .7 ? 1 : 0);
    const [uc, wc] = P(a, r * 1.08), [ud, wd] = P(b, r * 1.08); F.q([ud, y0 + h, wd], [uc, y0 + h, wc], [u, y0 + h + .85, w], [u, y0 + h + .85, w], [nu * .56, .83, nw * .56], [L.slate, C.one], 1, 2);
    for (const q of [.25, 1.1, 1.95]) { const [e, f] = P(a, r * 1.012), [g, j] = P(b, r * 1.012); F.q([g, y0 + q, j], [e, y0 + q, f], [e, y0 + q + .05, f], [g, y0 + q + .05, j], [nu, 0, nw], [L.metal, C.iron]); }
  }
}
/** Blank side or back wall: plain brick, maybe a few small windows higher up. */
function plainWall(F, len, h, m, { wins = 0, fh = 3.3, from = 1 } = {}) {
  if (m[0] === L.paint || m[0] === L.stucco || (m[0] === L.plaster && len < 30)) m = F.B.party;
  if (F.name && F.name === F.B.mural) { wins = 0; const H = Math.min(h - 2.4, (len - 1.6) * 1.25, 15), W = H * .8; F.B.signs.push({ F, u: len / 2, v: 1.2 + H / 2 + Math.max(0, h - 2.4 - H) * .55, w: 0, W, H, id: 'mural', bg: null }); } // a big picture on a bare wall
  if (!wins) { F.front(0, 0, len, h, 0, m); return; }
  const cols = [], n = Math.max(1, Math.floor(len / 4.6)); for (let i = 0; i < n; i++) { const c = len * (i + .5) / n; cols.push([c - .5, c + .5]); }
  const rows = []; for (let f = from; (f + 1) * fh < h - .4; f++) rows.push([f * fh + 1, f * fh + 2.35]);
  gridWall(F, 0, len, 0, h, cols, rows, m); for (const [a, b] of cols) for (const [c, d] of rows) win(F, a, c, b, d, { d: .14, fr: C.grey, mh: [.5], sill: [L.concrete, C.stone], wall: m });
}
const BRICKS = [[L.red, C.one], [L.orange, C.one], [L.brown, C.one], [L.pale, C.one], [L.red, [.92, .86, .84]], [L.orange, [.9, .8, .78]]];
const PAINTS = [C.cream, C.butter, C.rose, C.sage, C.sky, C.grey, C.white, C.warm, C.ochre, C.terra, C.mauve, C.sand];

// ------------------------------------------------------------------ building types. spec: { w, d, floors, right, left } (right/left = that side faces a street)
export const STYLES = {
  /** Terraced town house with a stoop. */
  rowhouse(B, s) {
    const { w, d } = s, fh = 3.35, base = 1.15, n = s.floors, h = base + n * fh + .55, S = B.frames(w, d), wall = s.wall || (B.chance(.68) ? B.pick(BRICKS) : [L.paint, B.pick(PAINTS)]), stone = [L.ashlar, B.pick([C.stone, C.sand, C.white]), .7], trim = B.pick([C.white, C.cream, C.black, C.green, C.white, C.navy]);
    B.flower = B.pick([[.85, .25, .28], [.9, .5, .65], [.95, .75, .25], [.75, .55, .85]]);
    const bays = w > 6.6 ? 3 : w > 5 ? 3 : 2, cols = [], bw = 1.0; for (let i = 0; i < bays; i++) { const c = w * (i + .5) / bays + (i - (bays - 1) / 2) * -.12; cols.push([c - bw / 2, c + bw / 2]); }
    const rows = []; for (let f = 1; f < n; f++) rows.push([base + f * fh + .75, base + f * fh + (f === n - 1 ? 2.45 : 2.75)]);
    const di = B.chance(.5) ? 0 : bays - 1, F = S.front, lin = B.pick([stone, stone, null]), key = B.chance(.4), wm = { d: .2, fr: trim, mh: [.5], mv: B.chance(.4) ? 1 : 0, sill: stone, lin, linh: .26, key: lin && key, wall };
    const g0 = base + .7, g1 = base + 2.85;
    F.front(0, 0, w, base, .06, stone); band(F, 0, w, base - .02, .14, .1, stone);
    gridWall(F, 0, w, base, base + fh, cols, [[g0, g1]], wall); gridWall(F, 0, w, base + fh, h - .5, cols, rows, wall);
    cols.forEach(([a, b], i) => { if (i === di) return; win(F, a, g0, b, g1, { ...wm, room: undefined, box: B.chance(.35) }); if (!B.lo) { F.front(a + .1, .35, b - .1, .95, .065, [L.plaster, C.black]); for (let k = 0; k < 5; k++) F.box(a + .15 + k * (b - a - .3) / 4 - .015, .35, a + .15 + k * (b - a - .3) / 4 + .015, .95, .07, .1, [L.metal, C.iron], 'flr'); } });
    // door bay: fill beside the door, surround, stoop
    const [a, b] = cols[di], dc = B.pick([C.green, C.wine, C.navy, C.black, C.red, C.teal, C.ochre]); if (!B.lo) F.front(a, g1, b, g1, 0, wall);
    door(F, a, base, b, g1, .32, dc, { glass: B.pick([0, .45, .6]), transom: .5, surround: stone });
    if (!B.lo) { F.box(a - .24, base, a, g1 + .1, 0, .1, stone, 'flrt'); F.box(b, base, b + .24, g1 + .1, 0, .1, stone, 'flrt'); F.box(a - .32, g1 + .1, b + .32, g1 + .34, 0, .26, stone, 'flrtb'); F.box(a - .38, g1 + .34, b + .38, g1 + .44, 0, .36, stone, 'flrtb', 1.05); }
    const st = 7, run = .3, su0 = a - .25, su1 = b + .25, dep = st * run + .7; // steps come out over the pavement's inner edge
    if (B.lo) F.box(su0, 0, su1, base * .55, 0, dep * .7, stone, 'flrt'); else {
      F.box(su0, 0, su1, base, 0, .7, stone, 'flrt'); for (let k = 0; k < st - 1; k++) { const y = base * (st - 1 - k) / st; F.box(su0, 0, su1, y, .7 + k * run, .7 + (k + 1) * run, stone, 'flrt', 1 - (k % 2) * .03); }
      for (const [u, sd] of [[su0 + .06, -1], [su1 - .06, 1]]) { const f = F.side(u, sd > 0 ? dep - run : 0, sd); if (sd > 0) { rail(f, 0, dep - run - .7, .15, 0, .95, { slope: base - .15 }); rail(f, dep - run - .7, dep - run - .02, base, 0, .95); } else { rail(f, .02, .7, base, 0, .95); rail(f, .7, dep - run, base, 0, .95, { slope: -(base - .15) }); } }
    }
    B.stoop = { u0: su0 - w / 2, u1: su1 - w / 2, out: dep };
    for (const [c, e] of cols) for (const [p, q] of rows) win(F, c, p, e, q, { ...wm, ac: B.chance(.1), box: B.chance(.12) });
    if (B.chance(.5)) band(F, 0, w, base + fh - .1, .2, .07, stone);
    cornice(F, 0, w, h - .62, .85, .48, [L.plaster, B.pick([trim, C.white, C.brown, C.cream])], { brackets: B.pick([.75, 1.1]), ends: (s.left ? 'l' : '') + (s.right ? 'r' : '') });
    sides(B, S, s, h, wall, fh, base, wm); flatRoof(B, w, d, h, { wall, par: .5 }); B.h = h;
  },
  /** Shop with flats above. */
  shop(B, s) {
    const { w, d } = s, gh = 4.3, fh = 3.3, n = s.floors - 1, h = gh + n * fh + .8, S = B.frames(w, d), F = S.front, wall = s.wall || (B.chance(.6) ? B.pick(BRICKS) : B.chance(.5) ? [L.paint, B.pick(PAINTS)] : [L.stucco, B.pick(PAINTS)]);
    const stone = [L.ashlar, B.pick([C.stone, C.sand, C.white, C.grey]), .7], trim = B.pick([C.white, C.black, C.cream, C.green, C.bronze, C.white]); B.flower = B.pick([[.85, .25, .28], [.9, .5, .65], [.95, .75, .25]]);
    const bays = Math.max(2, Math.round(w / 2.35)), bw = B.pick([1.05, 1.2, 1.35]), pair = w > 9 && B.chance(.3), cols = []; for (let i = 0; i < bays; i++) { const c = w * (i + .5) / bays; cols.push([c - bw / 2, c + bw / 2]); }
    const rows = []; for (let f = 0; f < n; f++) rows.push([gh + f * fh + .85, gh + f * fh + 2.6]);
    const wm = { d: .19, fr: trim, mh: [.5], mv: B.chance(.35) ? 1 : 0, sill: stone, lin: B.chance(.75) ? stone : null, linh: B.pick([.2, .28]), key: B.chance(.3), wall, shut: !pair && B.chance(.18) && w / bays > 2.6 ? B.pick([C.green, C.navy, C.wine, C.teal]) : null };
    gridWall(F, 0, w, gh, h - .1, cols, rows, wall); for (const [a, b] of cols) for (const [p, q] of rows) win(F, a, p, b, q, { ...wm, ac: B.chance(.12), box: B.chance(.1) });
    // shops along the front (and a door to the flats)
    const units = w > 11 ? 2 : 1, dw = w > 7.5 ? 1.5 : 0, uw = (w - dw) / units; for (let i = 0; i < units; i++) shopfront(F, i * uw + (i ? dw : 0), (i + 1) * uw + (i ? dw : 0), 0, gh, { door: units > 1 ? (i ? 1 : 0) : undefined });
    if (dw) { const u = units > 1 ? uw : w - dw; F.front(u, 2.95, u + dw, gh, 0, wall); F.front(u, 0, u + .24, 2.95, 0, wall); F.front(u + dw - .24, 0, u + dw, 2.95, 0, wall); door(F, u + .24, .02, u + dw - .24, 2.95, .3, B.pick([C.black, C.green, C.wine, C.navy]), { glass: .55, transom: .5, surround: wall }); }
    band(F, 0, w, gh + .02, .22, .1, stone);
    if (n >= 2 && B.chance(s.fire ?? .4) && w > 6) { const cu = Math.floor(B.r() * Math.max(1, bays - 1)), a = cols[cu][0] - .15, b = cols[Math.min(bays - 1, cu + 1)][1] + .15; fireEscape(F, a, b - a, rows.map((r) => r[0] - .25)); }
    const k = B.r(), ends = (s.left ? 'l' : '') + (s.right ? 'r' : ''); if (k < .72) cornice(F, 0, w, h - .85, .9, .5, [L.plaster, B.pick([trim, C.white, C.cream, C.brown, C.green])], { brackets: B.pick([.8, 1.2, 0]), dentils: B.chance(.4), ends }); else { band(F, 0, w, h - .55, .18, .09, stone); F.B.lo || F.box(w * .5 - 1.1, h, w * .5 + 1.1, h + .55, -.28, .06, wall, 'flrtk'); }
    sides(B, S, s, h, wall, fh, gh, wm, true); flatRoof(B, w, d, h, { wall }); B.h = h;
  },
  /** Old brick workshop building with broad multi-pane windows, now studios. */
  loft(B, s) {
    const { w, d } = s, gh = 4.8, fh = 4, n = s.floors - 1, h = gh + n * fh + .9, S = B.frames(w, d), wall = s.wall || B.pick([[L.red, C.one], [L.brown, C.one], [L.orange, C.one], [L.dark, C.one], [L.paint, B.pick([C.white, C.cream, C.grey])]]), conc = [L.concrete, B.pick([C.stone, C.grey, C.sand])], fr = B.pick([C.black, C.bronze, C.green, C.black]);
    const face = (F, len, shops) => {
      const bays = Math.max(1, Math.round(len / 4.3)), cw = len / bays, pw = .62, cols = [], rows = []; for (let i = 0; i < bays; i++) cols.push([i * cw + pw / 2 + (i ? 0 : pw / 2), (i + 1) * cw - pw / 2 - (i === bays - 1 ? pw / 2 : 0)]);
      for (let f = 0; f < n; f++) rows.push([gh + f * fh + .8, gh + f * fh + 3.25]);
      gridWall(F, 0, len, gh, h, cols, rows, wall);
      for (const [a, b] of cols) { for (const [p, q] of rows) win(F, a, p, b, q, { d: .24, fr, fw: .05, mv: Math.max(2, Math.round((b - a) / .85)), mh: [.25, .5, .75], sill: conc, lin: conc, linh: .3, linw: .03, wall, kind: 1 }); }
      if (!B.lo) for (let i = 0; i <= bays; i++) { const u = Math.min(len - pw / 2, Math.max(pw / 2, i * cw)); F.box(u - pw / 2 + .06, 0, u + pw / 2 - .06, h - .8, 0, .16, wall, 'flrt', .97); }
      cols.forEach(([a, b], i) => { const x0 = a, x1 = b; F.front(x0, gh - .5, x1, gh, 0, wall); const k = B.r(); if (!shops) { gridWall(F, x0, x1, 0, gh - .5, [[x0 + .3, x1 - .3]], [[1.2, gh - .8]], wall); win(F, x0 + .3, 1.2, x1 - .3, gh - .8, { d: .24, fr, fw: .05, mv: 3, mh: [.33, .66], sill: conc, wall, kind: 1 }); } else if (k < .3) shutter(F, x0, 0, x1, gh - .5, B.pick([C.grey, C.green, C.navy, C.wine, C.alu])); else shopfront(F, x0, x1, 0, gh - .48, { awn: B.chance(.3), c: fr }); });
      F.front(0, 0, cols[0][0], gh, 0, wall); F.front(cols[bays - 1][1], 0, len, gh, 0, wall); for (let i = 1; i < bays; i++) F.front(cols[i - 1][1], 0, cols[i][0], gh, 0, wall);
      band(F, 0, len, gh - .02, .3, .2, conc); band(F, 0, len, h - .8, .22, .2, conc); cornice(F, 0, len, h - .35, .45, .32, conc, {});
    };
    face(S.front, w, true); if (s.right) face(S.right, d, B.chance(.5)); else plainWall(S.right, d, h, wall, { wins: s.show ?? 1, fh }); if (s.left) face(S.left, d, B.chance(.5)); else plainWall(S.left, d, h, wall, { wins: s.show ?? 1, fh }); plainWall(S.back, w, h, wall, { wins: 1, fh });
    if (n > 2 && B.chance(.5)) fireEscape(S.front, w * .5 - 2.4, 4.4, Array.from({ length: n }, (_, f) => gh + f * fh + .55));
    flatRoof(B, w, d, h, { wall, par: 1, c: C.tar }); B.h = h;
  },
  /** Office block: stone or concrete grid, a glazed ground floor. */
  office(B, s) {
    const { w, d } = s, gh = 5.2, fh = 3.75, n = s.floors - 1, h = gh + n * fh + 1.1, S = B.frames(w, d), kind = s.kind ?? Math.floor(B.r() * 3), wall = s.wall || B.pick([[L.ashlar, C.stone], [L.ashlar, C.warm], [L.concrete, C.grey], [L.ashlar, C.white], [L.concrete, C.sand], [L.plaster, C.white]]), fr = B.pick([C.black, C.bronze, C.alu]);
    const face = (F, len, front) => {
      const bays = Math.max(2, Math.round(len / (kind === 1 ? 5.4 : 2.9))), cw = len / bays, pw = kind === 1 ? .7 : .85, cols = [], rows = []; for (let i = 0; i < bays; i++) cols.push([i * cw + pw / 2, (i + 1) * cw - pw / 2]);
      for (let f = 0; f < n; f++) rows.push([gh + f * fh + (kind === 1 ? .95 : .7), gh + f * fh + (kind === 1 ? 3.0 : 3.05)]);
      gridWall(F, 0, len, gh, h, cols, rows, wall); const mv = kind === 1 ? 3 : kind === 2 ? 1 : 0;
      for (const [a, b] of cols) for (const [p, q] of rows) win(F, a, p, b, q, { d: kind === 0 ? .42 : .22, fr, fw: .055, mv, mh: kind === 2 ? [.3] : [], wall, kind: 1, room: [3.4 * (kind === 1 ? 2 : 1), 3.1, 6, Math.floor(B.r2() * 97) + 100.5] });
      if (kind === 0 && !B.lo) for (let i = 0; i <= bays; i++) { const u = Math.max(.18, Math.min(len - .18, i * cw)); F.box(u - .18, gh, u + .18, h - .9, 0, .22, wall, 'flrt', 1.02); }
      if (kind === 2) for (let f = 1; f < n; f++) band(F, 0, len, gh + f * fh - .12, .22, .08, wall);
      // lobby / glazed ground floor between stone piers
      const gb = Math.max(2, Math.round(len / 5)), gw = len / gb, gc = []; for (let i = 0; i < gb; i++) gc.push([i * gw + .5, (i + 1) * gw - .5]);
      gridWall(F, 0, len, 0, gh, gc, [[.35, gh - .9]], wall); const room = B.room(12, 4.6, 8, 3), mid = Math.floor(gb / 2);
      gc.forEach(([a, b], i) => { if (front && i === mid) { door(F, a + .2, .02, b - .2, gh - .9, .5, C.bronze, { glass: .85, transom: 1.4, surround: wall, room }); F.front(a, .35, a + .2, gh - .9, 0, wall); F.front(b - .2, .35, b, gh - .9, 0, wall); F.B.lo || F.box(a - .2, gh - .85, b + .2, gh - .55, 0, 1.6, [L.metal, fr], 'flrtb'); B.signs.push({ F, u: (a + b) / 2, v: gh - .32, w: .06, W: 3.2, H: .42, id: 'office', bg: null }); } else win(F, a, .35, b, gh - .9, { d: .34, fr, fw: .06, mv: 2, mh: [.72], wall, room }); });
      band(F, 0, len, gh - .05, .32, .16, wall); band(F, 0, len, .0, .35, .08, [L.ashlar, C.grey]); if (kind === 1) band(F, 0, len, h - .3, .3, .06, wall); else cornice(F, 0, len, h - .75, .8, .5, wall, { dentils: kind === 0 });
    };
    face(S.front, w, true); if (s.right) face(S.right, d); else plainWall(S.right, d, h, wall, { wins: 1, fh, from: 2 }); if (s.left) face(S.left, d); else plainWall(S.left, d, h, wall, { wins: 1, fh, from: 2 }); plainWall(S.back, w, h, wall, { wins: 1, fh });
    flatRoof(B, w, d, h, { wall, par: 1 }); B.h = h;
  },
  /** Flats with balconies, shops or a lobby below. */
  apartment(B, s) {
    const { w, d } = s, gh = 4.2, fh = 3.05, n = s.floors - 1, h = gh + n * fh + .8, S = B.frames(w, d), c1 = B.pick([C.white, C.cream, C.warm, C.sand, C.rose, C.sky, C.sage, C.butter, C.terra]), wall = [L.stucco, c1], acc = B.pick([[L.orange, C.one], [L.brown, C.one], [L.planks, C.brown], [L.plaster, C.grey], [L.pale, C.one]]), fr = B.pick([C.white, C.black, C.alu, C.bronze]), glassR = B.chance(.5);
    const face = (F, len, front) => {
      const bays = Math.max(2, Math.round(len / 3.6)), cw = len / bays, cols = [], rows = [], doors = []; for (let i = 0; i < bays; i++) { const c = (i + .5) * cw, bal = i % 2 === (bays % 2 ? 1 : 0) || bays < 3; const hw = bal ? 1.05 : .72; cols.push([c - hw, c + hw]); doors.push(bal); }
      const u0 = 0; let u = u0; // two column types need their own rows
      const wv0 = (f, bal) => gh + f * fh + (bal ? .06 : .85), wv1 = (f) => gh + f * fh + 2.35;
      if (B.lo) F.front(0, gh, len, h, 0, wall); else { for (const c of [...cols, [len, len]]) { F.front(u, gh, c[0], h, 0, wall); u = c[1]; } cols.forEach((c, i) => { let v = gh; const m = doors[i] ? acc : wall; for (let f = 0; f < n; f++) { F.front(c[0], v, c[1], wv0(f, doors[i]), 0, m); v = wv1(f); } F.front(c[0], v, c[1], h, 0, m); }); }
      cols.forEach(([a, b], i) => { for (let f = 0; f < n; f++) {
        win(F, a, wv0(f, doors[i]), b, wv1(f), { d: .2, fr, mv: 1, mh: doors[i] ? [] : [.62], sill: doors[i] ? null : [L.concrete, C.stone], wall, ac: !doors[i] && B.chance(.08) });
        if (doors[i]) { const bu0 = a - .45, bu1 = b + .45, v = gh + f * fh, o = 1.25; F.box(bu0, v - .12, bu1, v + .06, 0, o, [L.concrete, C.white], 'flrtb'); if (B.lo) { F.front(bu0, v, bu1, v + 1, o - .03, [L.plaster, glassR ? C.sky : C.iron], .8); continue; }
          if (glassR) { F.box(bu0 + .03, v + .1, bu1 - .03, v + 1.02, o - .06, o - .04, [L.plaster, [.60, .72, .76]], 'fk'); F.box(bu0, v + 1.02, bu1, v + 1.07, o - .08, o - .02, [L.metal, C.alu], 'flrtk'); for (const uu of [bu0 + .04, bu1 - .06]) F.box(uu, v + .06, uu + .02, v + 1.02, .02, o - .05, [L.plaster, [.60, .72, .76]], 'lr'); } else { rail(F, bu0 + .02, bu1 - .02, v + .06, o - .05, 1, { step: .13, c: fr }); for (const [sd, uu] of [[-1, bu0 + .03], [1, bu1 - .03]]) rail(F.side(uu, sd < 0 ? 0 : o - .05, sd), 0, o - .05, v + .06, 0, 1, { step: .13, c: fr }); }
          if (B.r2() < .45) { const pu = bu0 + .2 + B.r2() * .4; F.box(pu, v + .06, pu + .34, v + .4, o - .5, o - .16, [L.plaster, C.terra], 'flrtk'); F.box(pu - .08, v + .38, pu + .42, v + .85 + B.r2() * .3, o - .56, o - .1, [L.stucco, [.32, .48, .24]], 'flrtk'); } }
      } });
      if (front) { const units = Math.max(1, Math.round((len - 3) / 7)), uw = (len - 3) / units, m = Math.floor(units / 2); let x = 0; for (let i = 0; i < units; i++) { if (i === m) { lobby(x); x += 3; } shopfront(F, x, x + uw, 0, gh); x += uw; } } else { F.front(0, 0, len, gh, 0, acc); if (!B.lo) for (let i = 0; i < bays; i++) F.box(cols[i][0], 1.8, cols[i][1], 2.6, 0, .02, [L.plaster, C.black], 'f'); }
      function lobby(x) { F.front(x, 0, x + .6, gh, 0, acc); F.front(x + 2.4, 0, x + 3, gh, 0, acc); F.front(x + .6, 2.9, x + 2.4, gh, 0, acc); door(F, x + .6, .02, x + 2.4, 2.9, .7, fr === C.white ? C.navy : fr, { glass: .82, transom: .5, surround: acc }); F.B.lo || F.box(x + .2, 3.0, x + 2.8, 3.2, 0, 1.7, [L.metal, C.iron], 'flrtb'); B.signs.push({ F, u: x + 1.5, v: 3.55, w: .06, W: 1.6, H: .36, id: 'office', bg: null }); }
      band(F, 0, len, gh - .02, .2, .1, [L.concrete, C.white]); band(F, 0, len, h - .3, .3, .12, [L.concrete, C.white]);
    };
    face(S.front, w, true); if (s.right) face(S.right, d); else plainWall(S.right, d, h, wall, { wins: 1, fh, from: 2 }); if (s.left) face(S.left, d); else plainWall(S.left, d, h, wall, { wins: 1, fh, from: 2 }); plainWall(S.back, w, h, wall, { wins: 1, fh });
    flatRoof(B, w, d, h, { wall, par: .9 }); B.h = h;
  },
  /** Curtain-wall tower on a stone podium. */
  glass(B, s) {
    const { w, d } = s, gh = 6, fh = 3.9, n = s.floors - 1, h = gh + n * fh + 1.4, S = B.frames(w, d), sp = B.pick([[.34, .40, .45], [.26, .33, .36], [.42, .45, .47], [.30, .34, .42]]), mu = B.pick([C.alu, C.white, C.iron]), wall = [L.ashlar, B.pick([C.white, C.grey, C.stone])];
    for (const [F, len, st] of [[S.front, w, 1], [S.right, d, s.right], [S.back, w, 0], [S.left, d, s.left]]) {
      const bays = Math.round(len / 1.55), cw = len / bays;
      for (let f = 0; f < n; f++) { const v = gh + f * fh, room = B.room(4.65, 3.3, 7, 1); F.front(0, v, len, v + .75, -.02, [L.plaster, sp], 1); if (B.lo) F.glass(0, v + .75, len, v + fh, -.02, room, 0, .55); else for (let i = 0; i < bays; i += 3) F.glass(i * cw, v + .75, Math.min(len, (i + 3) * cw), v + fh, -.02, B.room(4.65, 3.3, 7, 1), 0, .55); band(F, 0, len, v + .72, .06, .05, [L.metal, mu]); band(F, 0, len, v - .03, .06, .05, [L.metal, mu]); }
      if (!B.lo) for (let i = 0; i <= bays; i++) { const u = Math.min(len - .03, Math.max(.03, i * cw)); F.box(u - .035, gh, u + .035, h - 1.4, -.02, .14, [L.metal, mu], 'flr'); }
      F.front(0, h - 1.4, len, h, 0, [L.metal, mu], .9);
      const gb = Math.max(2, Math.round(len / 5.5)), gw = len / gb, gc = []; for (let i = 0; i < gb; i++) gc.push([i * gw + .4, (i + 1) * gw - .4]); gridWall(F, 0, len, 0, gh, gc, [[.2, gh - 1]], wall);
      const room = B.room(14, 5.4, 9, 3); gc.forEach(([a, b], i) => { if (st && F === S.front && i === Math.floor(gb / 2)) { door(F, a, .02, b, gh - 1, .6, C.iron, { glass: .9, transom: 2.2, surround: wall, room }); F.B.lo || F.box(a - .4, 3.4, b + .4, 3.6, 0, 2.2, [L.metal, mu], 'flrtb'); B.signs.push({ F, u: (a + b) / 2, v: gh - .5, w: .06, W: 3.6, H: .5, id: 'office', bg: null }); } else win(F, a, .2, b, gh - 1, { d: .3, fr: mu, mv: 2, mh: [.7], wall, room }); });
      band(F, 0, len, gh - .3, .3, .25, wall);
    }
    flatRoof(B, w, d, h, { wall: [L.metal, mu], par: 1.4 }); B.h = h;
  },
  /** Harbour shed: corrugated or brick walls, roller doors, pitched roof. */
  shed(B, s) {
    const { w, d } = s, h = s.h || B.range(6.5, 8.5), rise = Math.min(4, w * .14), S = B.frames(w, d), wall = s.wall || (B.chance(.65) ? [L.corr, B.pick([C.grey, C.sky, C.sage, C.terra, C.cream, C.blue, C.red]), 1] : B.pick([[L.red, C.one], [L.brown, C.one]])), base = [L.concrete, C.grey], F = S.front, tr = [L.metal, B.pick([C.white, C.navy, C.grey, C.green])];
    const doors = Math.max(1, Math.round(w / 8)), dw = 4.2, dh = 4.3; const cols = []; for (let i = 0; i < doors; i++) { const c = w * (i + .5) / doors; cols.push([c - dw / 2, c + dw / 2]); }
    gridWall(F, 0, w, 0, h, cols, [[0, dh]], wall); for (const [a, b] of cols) { shutter(F, a, 0, b, dh, B.pick([C.alu, C.navy, C.green, C.red, C.grey]), .3); if (!B.lo) { for (const u of [a - .22, b + .02]) F.box(u, 0, u + .2, dh + .2, 0, .06, tr, 'flrt'); F.box(a - .22, dh, b + .22, dh + .25, 0, .06, tr, 'flrtb'); F.box(a - .3, dh + .5, b + .3, dh + .58, 0, 1.5, tr, 'flrtb'); for (const u of [a - .5, b + .3]) F.box(u, 0, u + .2, 1.1, .1, .3, [L.metal, C.butter], 'flrt'); } }
    B.signs.push({ F, u: w / 2, v: h + rise * .28, w: .05, W: Math.min(w * .5, 9), H: 1.5, id: 'shed', bg: null });
    F.q([0, h, 0], [w, h, 0], [w / 2, h + rise, 0], [w / 2, h + rise, 0], [0, 0, 1], wall); S.back.q([0, h, 0], [w, h, 0], [w / 2, h + rise, 0], [w / 2, h + rise, 0], [0, 0, 1], wall);
    for (const [G, len] of [[S.right, d], [S.back, w], [S.left, d]]) { if (B.lo) G.front(0, 0, len, h, 0, wall); else { const nb = Math.max(1, Math.round(len / 6)), cc = []; for (let i = 0; i < nb; i++) { const c = len * (i + .5) / nb; cc.push([c - 1.4, c + 1.4]); } gridWall(G, 0, len, 0, h, cc, [[h - 2.2, h - 1]], wall); for (const [a, b] of cc) win(G, a, h - 2.2, b, h - 1, { d: .1, fr: C.white, fw: .05, mv: 3, mh: [.5], wall, kind: 1 }); G.box(0, 0, len, .7, 0, .05, base, 'ft'); } }
    const ov = .45, nl = Math.hypot(rise, w / 2), rm = [L.corr, B.pick([C.grey, C.terra, C.alu, C.sage]), 1.2]; // two slopes with overhang
    for (const [G, len] of [[S.right, d], [S.left, d]]) { const k = rise / (w / 2); G.q([-ov, h - ov * k, ov], [len + ov, h - ov * k, ov], [len + ov, h + rise, -w / 2], [-ov, h + rise, -w / 2], [0, (w / 2) / nl, rise / nl], rm, 1, 0); if (!B.lo) G.q([len + ov, h - ov * k - .08, ov], [-ov, h - ov * k - .08, ov], [-ov, h + rise - .08, -w / 2], [len + ov, h + rise - .08, -w / 2], [0, -(w / 2) / nl, -rise / nl], rm, .4, 0); }
    if (!B.lo) for (let i = 1; i < d / 7; i++) { const z = -i * 7, y = h + rise; F.box(w / 2 - .5, y - .2, w / 2 + .5, y + .55, z - .5, z + .5, [L.metal, C.alu], 'flrtk'); }
    B.h = h + rise;
  },
  /** Detached two-storey house, pitched slate or tile roof, porch. */
  house(B, s) {
    const { w, d } = s, h = 6, rise = d * .36, S = B.frames(w, d), F = S.front, wall = s.wall || (B.chance(.55) ? [L.planks, B.pick([C.white, C.butter, C.sky, C.sage, C.cream, C.rose, C.grey]), .9] : B.pick(BRICKS)), base = [L.ashlar, C.grey, .6], rm = B.pick([[L.slate, C.one], [L.slate, [.8, .9, 1]], [L.clay, C.one]]), trim = B.pick([C.white, C.white, C.cream]), dc = B.pick([C.red, C.navy, C.green, C.teal, C.wine]), wm = { d: .12, fr: trim, mh: [.5], mv: 1, sill: [L.plaster, trim], lin: [L.plaster, trim], linh: .14, linw: .06, wall, shut: B.chance(.5) ? B.pick([C.green, C.navy, C.wine, C.black]) : null };
    const wall2 = (G, len, front) => { const nb = Math.max(2, Math.round(len / 3)), c = []; for (let i = 0; i < nb; i++) { const m = len * (i + .5) / nb; c.push([m - .5, m + .5]); } const di = front ? Math.floor(nb / 2) : -1; gridWall(G, 0, len, 0, h, c, [[1.25, 2.75], [4.05, 5.4]], wall); c.forEach(([a, b], i) => { if (i === di) { if (!B.lo) G.front(a, 1.25, b, 2.75, 0, wall); door(G.sub(0, .02), a - .02, .35, b + .02, 2.6, .03, dc, { glass: .35, transom: 0 }); } else win(G, a, 1.25, b, 2.75, wm); win(G, a, 4.05, b, 5.4, wm); }); G.box(0, 0, len, .4, 0, .06, base, 'ft'); band(G, 0, len, h - .22, .22, .08, [L.plaster, trim]); };
    wall2(F, w, true); wall2(S.right, d); wall2(S.back, w); wall2(S.left, d);
    const ov = .5, nl = Math.hypot(rise, d / 2), k = rise / (d / 2); for (const G of [S.front, S.back]) { G.q([-ov, h - ov * k, ov], [w + ov, h - ov * k, ov], [w + ov, h + rise, -d / 2], [-ov, h + rise, -d / 2], [0, (d / 2) / nl, rise / nl], rm, 1, 0); G.box(-ov, h - ov * k - .16, w + ov, h - ov * k + .02, ov - .06, ov, [L.plaster, trim], 'fb'); G.q([w + ov, h - ov * k - .1, ov], [-ov, h - ov * k - .1, ov], [-ov, h + rise - .1, -d / 2], [w + ov, h + rise - .1, -d / 2], [0, -(d / 2) / nl, -rise / nl], [L.plaster, trim], .5, 0); }
    for (const G of [S.right, S.left]) G.q([0, h, 0], [d, h, 0], [d / 2, h + rise, 0], [d / 2, h + rise, 0], [0, 0, 1], wall);
    // porch
    const pw = Math.min(w * .62, 5.2), pu = (w - pw) / 2, pd = 1.9; F.box(pu, 0, pu + pw, .35, 0, pd, [L.planks, C.grey], 'flrt'); F.box(pu + pw / 2 - .8, 0, pu + pw / 2 + .8, .18, pd, pd + .35, base, 'flrt');
    if (!B.lo) for (const u of [pu + .08, pu + pw * .3, pu + pw * .7, pu + pw - .2]) F.box(u, .35, u + .13, 2.85, pd - .2, pd - .07, [L.plaster, trim], 'flrk'); F.box(pu - .15, 2.85, pu + pw + .15, 3.02, 0, pd + .12, [L.plaster, trim], 'flrb'); F.q([pu - .2, 3.0, pd + .18], [pu + pw + .2, 3.0, pd + .18], [pu + pw + .2, 3.55, 0], [pu - .2, 3.55, 0], [0, .96, .28], rm, 1, 0);
    if (!B.lo) { rail(F, pu + .1, pu + pw * .3, .35, pd - .13, .85, { c: trim }); rail(F, pu + pw * .7, pu + pw - .12, .35, pd - .13, .85, { c: trim }); }
    const cu = w * B.pick([.12, .8]); F.box(cu, h + rise * .2, cu + .8, h + rise + .9, -d * .62, -d * .62 + .8, [L.red, C.one], 'flrtk'); B.h = h + rise;
  },
};
/** Side and back walls shared by the narrow types; a side on a street gets windows like the front. */
function sides(B, S, s, h, wall, fh, g0, wm, shop = false) {
  for (const [F, on] of [[S.right, s.right], [S.left, s.left]]) {
    if (!on) { plainWall(F, s.d, h, wall, { wins: s.show ?? 0, fh }); continue; }
    const nb = Math.max(2, Math.round(s.d / 2.7)), cols = [], rows = []; for (let i = 0; i < nb; i++) { const c = s.d * (i + .5) / nb; cols.push([c - .52, c + .52]); } for (let v = g0; v + 2.7 < h - .3; v += fh) rows.push([v + .85, v + 2.6]);
    gridWall(F, 0, s.d, g0, h, cols, rows, wall); for (const [a, b] of cols) for (const [p, q] of rows) win(F, a, p, b, q, { ...wm, key: false, shut: null });
    const near = F === S.right ? [0, 4.6] : [s.d - 4.6, s.d], rest = F === S.right ? [4.6, s.d] : [0, s.d - 4.6];
    if (shop && s.d > 8) { shopfront(F, near[0], near[1], 0, g0, { door: .5 }); F.front(rest[0], 0, rest[1], g0, 0, wall); if (!B.lo) { const m = (rest[0] + rest[1]) / 2; F.box(m - .5, 0, m + .5, 2.2, 0, .04, [L.metal, C.green], 'flrt'); } } else F.front(0, 0, s.d, g0, 0, shop ? wall : [L.ashlar, C.stone, .7]);
    band(F, 0, s.d, g0, .2, .08, [L.ashlar, C.stone, .7]); cornice(F, 0, s.d, h - .62, .7, .4, [L.plaster, wm.fr], { ends: '' });
  }
  plainWall(S.back, s.w, h, wall, { wins: 1, fh });
}

/** Build one building: its light version, the windows of both, its signs and doors. Returns { nv, hi:{g}, lo:{f,g}, h, signs, stoop }.
 *  The detailed walls are only counted (nv points); makeWalls builds them when somebody comes near. */
export function makeBuilding(style, spec, seed) {
  const a = new Building(seed), b = new Building(seed, true); a.mural = b.mural = spec.mural; a.f.dry = true;
  STYLES[style](a, spec); STYLES[style](b, spec);
  const signs = a.signs.map((s) => ({ x: s.F.X(s.u, s.w), y: s.v, z: s.F.Z(s.u, s.w), ux: s.F.ux, uz: s.F.uz, W: s.W, H: s.H, id: s.id, bg: s.bg, span: s.span, trade: s.trade }));
  const doors = a.doors.map((q) => ({ x: q.F.X(q.u, 0), z: q.F.Z(q.u, 0), nx: q.F.nx, nz: q.F.nz, W: q.W, y: q.y || 0 }));
  return { doors, nv: a.f.v, hi: { g: a.g.v ? a.g.build() : null }, lo: { f: b.f.build(), g: b.g.v ? b.g.build() : null }, h: a.h, signs, stoop: a.stoop, tris: [a.f.tris + a.g.tris, b.f.tris + b.g.tris] };
}
/** The detailed walls of one building (nv: how many points makeBuilding counted). */
export function makeWalls(style, spec, seed, nv) { const a = new Building(seed); a.mural = spec.mural; a.f = new Geo(1, nv); STYLES[style](a, spec); return a.f.build(); }
