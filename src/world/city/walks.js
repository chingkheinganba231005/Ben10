// Where people can walk: the pavements of every street, the crossings, the promenade, the square, the museum's forecourt
// and the park paths, as links between corners. Each link gets two lines to walk along (keep right), found the first time
// someone needs them: they lead around lamps, trees, benches, café tables and doorsteps. City coordinates.
import { CITY_Z, CURB, NODES, SEGS } from './plan.js';
import { PATHS } from './land.js';
import { MUSEUM } from './landmarks.js';

const STEP = .5, SIDE = .2, CELL = 40, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const SQUARE = { x: -154, z: -17, r: 9.7 };

export class Walks {
  /** ground: the city map (for steps), collision: whatever stands in the way. */
  constructor(map, collision) {
    this.map = map; this.col = collision; this.nodes = []; this.links = []; this.cells = new Map(); this._streets(); this._promenade(); this._fair(); this._square(); this._plaza(); this._park();
    for (const l of this.links) { const x0 = Math.min(l.x0, l.x1) - 2, x1 = Math.max(l.x0, l.x1) + 2, z0 = Math.min(l.z0, l.z1) - 2, z1 = Math.max(l.z0, l.z1) + 2; for (let i = Math.floor(x0 / CELL); i <= x1 / CELL; i++) for (let j = Math.floor(z0 / CELL); j <= z1 / CELL; j++) { const k = i * 4096 + j; (this.cells.get(k) || this.cells.set(k, []).get(k)).push(l); } }
  }
  _node(x, z) { const n = { x, z, links: [] }; this.nodes.push(n); return n; }
  /** o: { lo, hi: how far the line may move sideways, a, b: where the two lanes would like to be, road: { axis, node, c, hw } } */
  _link(a, b, o = {}) {
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); if (L < .5) return null; const l = { a, b, x0: a.x, z0: a.z, x1: b.x, z1: b.z, L, dx: dx / L, dz: dz / L, nx: o.nx ?? -dz / L, nz: o.nz ?? dx / L, lo: -1.1, hi: 1.1, pa: -.5, pb: .5, w: 1, kind: 'path', lanes: null, ...o };
    l.right = (-l.dz) * l.nx + l.dx * l.nz > 0 ? 1 : 0; /* the lane (0 = a, 1 = b) on the right when walking from a to b */ a.links.push(l); b.links.push(l); this.links.push(l); return l;
  }
  _streets() {
    this.corner = NODES.map((n) => { const q = {}; for (const sx of [-1, 1]) for (const sz of [-1, 1]) q[sx + '|' + sz] = this._node(n.x + sx * (n.hx + .6 * n.a.sw), n.z + sz * (n.hz + .6 * n.s.sw)); return q; });
    const cuts = { alder1: -17, 'linden-1': -17, maple1: -154, 'union-1': -154 }; this.cut = {}; // where the paths of the square meet the pavement
    for (const s of SEGS) for (const side of [-1, 1]) {
      const z = s.along === 'z', A = this.corner[s.from.i][z ? side + '|1' : '1|' + side], B = this.corner[s.to.i][z ? side + '|-1' : '-1|' + side], sw = s.sw, o = { kind: 'side', nx: z ? side : 0, nz: z ? 0 : side, lo: .32 - .6 * sw, hi: .4 * sw - .3, pa: -.18 * sw, pb: .17 * sw, w: s.kind === 1 ? 1.5 : 1, seg: s, side };
      const id = s.road.id + side, c = cuts[id], in_ = c !== undefined && c > s.a0 && c < s.a1 && !this.cut[id]; if (!in_) { this._link(A, B, o); continue; }
      const M = this.cut[id] = z ? this._node(A.x, c) : this._node(c, A.z); this._link(A, M, o); this._link(M, B, o);
    }
    for (const n of NODES) { const q = this.corner[n.i]; for (const [on, a, b, axis, hw] of [[n.n, '-1|1', '1|1', 'x', n.hx], [n.so, '-1|-1', '1|-1', 'x', n.hx], [n.e, '1|-1', '1|1', 'z', n.hz], [n.w, '-1|-1', '-1|1', 'z', n.hz]]) this._link(q[a], q[b], on ? { kind: 'cross', road: { axis, node: n, c: axis === 'x' ? n.x : n.z, hw }, w: .35 } : { kind: 'side', lo: -1.5, hi: 1.1, pa: -.6, pb: .6, w: .8, seg: null }); }
  }
  _promenade() { // two walks between the rows of trees along the water, joined to every street that ends there
    const bay = NODES.filter((n) => n.a.id === 'bay').sort((p, q) => p.z - q.z); let last = null;
    for (const n of bay) for (const s of n.s.id === 'maple' ? [-1, 1] : [1]) { const c = this.corner[n.i]['1|' + s], P = [this._node(222.4, c.z), this._node(229.2, c.z)], o = { lo: -1.6, hi: 1.6, pa: -.6, pb: .6, w: 1.2 }; this._link(c, P[0], { ...o, w: .5 }); this._link(P[0], P[1], { ...o, w: .5 }); if (last && !(n.s.id === 'maple' && s === 1)) for (const k of [0, 1]) this._link(last[k], P[k], o); last = P; }
  }
  _fair() { // round the rides at the point, joined to the promenade and to Harbour Street
    const N = [[226, -474], [220, -491], [218, -514], [196, -519], [170, -518], [147, -505], [143.5, -474], [163, -471.5], [190, -480], [206, -472.5]].map(([x, z]) => this._node(x, z)), o = { lo: -1.7, hi: 1.7, pa: -.6, pb: .6, w: 1.5, kind: 'plaza' }; for (let i = 0; i < N.length; i++) this._link(N[i], N[(i + 1) % N.length], o); this._link(N[1], N[8], o); this._link(N[8], N[5], { ...o, w: .7 });
    const n = NODES.find((m) => m.a.id === 'bay' && m.s.id === 'harbour'); if (!n) return; const q = this.corner[n.i]; this._link(q['1|-1'], N[9], { ...o, w: 1 }); this._link(q['-1|-1'], N[9], { ...o, w: .8 }); let best = null, bd = 1e9; for (const m of this.nodes) { if (Math.abs(m.x - 229.2) > .1) continue; const d = Math.abs(m.z - N[0].z); if (d < bd) { bd = d; best = m; } } if (best) this._link(best, N[0], o);
  }
  _square() {
    const { x, z, r } = SQUARE, ring = []; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; ring.push(this._node(x + Math.sin(a) * r, z + Math.cos(a) * r)); } for (let i = 0; i < 8; i++) this._link(ring[i], ring[(i + 1) % 8], { lo: -.7, hi: .9, pa: -.35, pb: .45, w: 1.6, kind: 'plaza' });
    for (const [id, i] of [['union-1', 0], ['linden-1', 2], ['maple1', 4], ['alder1', 6]]) if (this.cut[id]) this._link(this.cut[id], ring[i], { lo: -1.9, hi: 1.9, pa: -.8, pb: .8, w: 1.5, kind: 'plaza' });
  }
  _plaza() { const n = NODES.find((m) => m.a.id === 'main' && m.s.id === 'north'); if (!n) return; const q = this.corner[n.i], z = MUSEUM.z0 - 4.2, a = this._node(-13, z), b = this._node(13, z), c = this._node(0, z), o = { lo: -2, hi: 2, pa: -.9, pb: .9, w: 1.6, kind: 'plaza' }; this._link(q['-1|1'], a, o); this._link(a, c, o); this._link(c, b, o); this._link(b, q['1|1'], o); }
  _park() {
    const at = new Map(), node = (x, z) => { const k = x + ',' + z; let n = at.get(k); if (!n) at.set(k, n = this._node(x, z)); return n; }; let first = null; const start = [];
    for (const [w, P] of PATHS) for (let i = 0; i < P.length; i++) { const n = node(...P[i]); if (P[i][1] < 258 && !start.includes(n)) start.push(n); if (i) this._link(node(...P[i - 1]), n, { lo: .35 - w, hi: w - .35, pa: -.42 * w, pb: .42 * w, w: .9, kind: 'park' }); first ||= n; }
    for (const s of start) { let best = null, bd = 60; for (const l of this.links) if (l.kind === 'side' && l.seg?.road.id === 'park' && l.side === 1) for (const n of [l.a, l.b]) { const d = Math.hypot(n.x - s.x, n.z - s.z); if (d < bd) { bd = d; best = n; } } if (best) this._link(best, s, { lo: -1, hi: 1, w: .5, kind: 'path' }); }
  }
  /** The two lines of a link, worked out once: sideways offsets every half metre. */
  lanes(l) {
    if (l.lanes) return l.lanes; const n = Math.max(2, Math.round(l.L / STEP)), m = Math.max(3, Math.round((l.hi - l.lo) / SIDE) + 1), h = l.L / n, w = (l.hi - l.lo) / (m - 1), base = new Float32Array((n + 1) * m), col = this.col, solid = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j < m; j++) { // how free is this spot?
      const v = l.lo + j * w, x = l.x0 + l.dx * i * h + l.nx * v, z = l.z0 + l.dz * i * h + l.nz * v, Z = z + CITY_Z; let c = 0;
      for (const k of col.near(x, Z)) { if (k.step || (k.base ?? 0) > 2 || (k.top !== undefined && k.top < .32)) continue; const dx = x - k.x, dz = Z - k.z, d = k.r !== undefined ? Math.hypot(dx, dz) - k.r : Math.hypot(Math.max(0, Math.abs(dx * k.ux + dz * k.uz) - k.hx), Math.max(0, Math.abs(-dx * k.uz + dz * k.ux) - k.hz)); if (d < .27) { c = 60; break; } if (d < .55) c = Math.max(c, (.55 - d) * 5); }
      if (c < 60 && this.map.stairs(x, z) > CURB + .02) c = 60; base[i * m + j] = c;
    }
    void solid; const cost = new Float32Array((n + 1) * m), from = new Int8Array((n + 1) * m);
    l.lanes = [l.pa, l.pb].map((want) => {
      for (let i = 0; i <= n; i++) for (let j = 0; j < m; j++) { const o = i * m + j, own = base[o] + Math.abs(l.lo + j * w - want) * .5; if (!i) { cost[o] = own; continue; } let b = 1e9, bk = 0; for (let k = -2; k <= 2; k++) { const q = j + k; if (q < 0 || q >= m) continue; const c = cost[(i - 1) * m + q] + Math.abs(k) * .34; if (c < b) { b = c; bk = k; } } cost[o] = own + b; from[o] = bk; }
      let j = 0; for (let k = 1; k < m; k++) if (cost[n * m + k] < cost[n * m + j]) j = k; const v = new Float32Array(n + 1); let bad = 0; for (let i = n; i >= 0; i--) { v[i] = l.lo + j * w; if (base[i * m + j] >= 60) bad++; j += from[i * m + j]; }
      for (let p = 0; p < 3; p++) { let a = v[0]; for (let i = 1; i < n; i++) { const b = v[i]; v[i] = (a + 2 * b + v[i + 1]) / 4; a = b; } } if (bad > 1) l.bad = true; return v;
    }); l.n = n; l.h = h; return l.lanes;
  }
  /** Point on a lane, s metres from the link's start. */
  at(l, lane, s, o) { const v = this.lanes(l)[lane], f = clamp(s / l.h, 0, l.n - 1e-4), i = Math.floor(f), q = v[i] + (v[i + 1] - v[i]) * (f - i); o.x = l.x0 + l.dx * s + l.nx * q; o.z = l.z0 + l.dz * s + l.nz * q; return o; }
  near(x, z, r, out = []) { out.length = 0; const seen = this._seen = (this._seen || 0) + 1; for (let i = Math.floor((x - r) / CELL); i <= (x + r) / CELL; i++) for (let j = Math.floor((z - r) / CELL); j <= (z + r) / CELL; j++) for (const l of this.cells.get(i * 4096 + j) || []) if (l.seen !== seen) { l.seen = seen; out.push(l); } return out; }
  /** The closest place to get back onto the walks: { l, s, d }. */
  closest(x, z, r = 40) { let best = null; for (const l of this.near(x, z, r, this._tmp ||= [])) { if (l.kind === 'cross' || l.bad) continue; const s = clamp((x - l.x0) * l.dx + (z - l.z0) * l.dz, 0, l.L), d = Math.hypot(x - l.x0 - l.dx * s, z - l.z0 - l.dz * s); if (!best || d < best.d) best = { l, s, d }; } return best; }
}
