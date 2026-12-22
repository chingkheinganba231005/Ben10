// Traffic for the whole grid: lanes and turning paths built from the street plan, cars that follow them, keep their
// distance, obey signals and stop signs, give way when turning and brake for whoever stands in the road; plus parked
// cars in the car parks and along the kerbs. City coordinates throughout (the fleet sits in the city's group).
import * as THREE from 'three';
import { NODES, SEGS, rng, inCity } from './plan.js';
import { BRIDGE, TUNNEL, bridgeY } from './land.js';

const LB = 4.6, LE = 5.75; // where a lane starts after a crossing and ends at the stop line, from the crossing's edge
const V = { x: 0, y: 0, z: 0 }, A = { ...V }, B = { ...V }, C = { ...V };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Lanes (straight) and turns (curves) between crossings, each with a list of the cars on it, first = furthest ahead. */
export class RoadNet {
  constructor() {
    this.lanes = []; this.turns = [];
    this.nodes = NODES.map((n) => ({ n, x: n.x, z: n.z, in: [], out: [], sig: !!n.sig, off: ((n.x * .013 + n.z * .021) % 1 + 1) % 1, res: new Set(), major: n.a.kind === 1 ? 'z' : n.s.id === 'south' || n.s.id === 'north' ? 'x' : 'z' }));
    for (const s of SEGS) this._seg(s.along, s.c, s.a0, s.a1, s.hw, s.kind, this.nodes[s.from.i], this.nodes[s.to.i], s);
    const br = NODES.find((n) => n.bridge), tu = NODES.find((n) => n.tunnel), exit = () => ({ exit: true, in: [], out: [] });
    this._seg('x', BRIDGE.z, br.x + br.hx, 760, BRIDGE.hw, 1, this.nodes[br.i], this.bridgeEnd = exit(), { bridge: true });
    this._seg('x', TUNNEL.z, TUNNEL.x - 20, tu.x - tu.hx, 5, 2, this.tunnelEnd = exit(), this.nodes[tu.i], { tunnel: true });
    for (const n of this.nodes) this._node(n);
    this.total = this.lanes.reduce((a, l) => a + l.w, 0);
  }
  _seg(along, c, a0, a1, hw, kind, from, to, seg) {
    const us = kind === 1 ? [2.05, (4 + hw) / 2 - .05] : [hw > 5.2 ? (hw - 2.25) / 2 + .05 : hw / 2];
    for (const dir of [1, -1]) us.forEach((u, k) => {
      const F = dir > 0 ? from : to, T = dir > 0 ? to : from, s = dir > 0 ? a0 + (F.exit ? 0 : LB) : a1 - (F.exit ? 0 : LB), e = dir > 0 ? a1 - (T.exit ? 0 : LE) : a0 + (T.exit ? 0 : LE);
      const l = { lane: true, seg, along, dir, k, n: us.length, u, from: F, to: T, len: Math.abs(e - s), hw, kind, cars: [], next: [], bus: hw >= 6, vmax: seg.bridge ? 17 : kind === 1 ? 13 : 9.5 };
      l.hx = along === 'x' ? dir : 0; l.hz = along === 'z' ? dir : 0; l.x0 = along === 'z' ? c - dir * u : s; l.z0 = along === 'z' ? s : c + dir * u; l.yaw = Math.atan2(l.hx, l.hz); l.w = l.len * (kind === 1 ? 2.4 : 1) * (seg.bridge ? .4 : 1);
      this.lanes.push(l); F.out.push(l); T.in.push(l);
    });
  }
  _node(n) {
    for (const a of n.in) {
      for (const pass of [0, 1]) {
        if (a.next.length) break;
        for (const b of n.out) {
          if (b.seg === a.seg) continue; const cr = a.hz * b.hx - a.hx * b.hz, way = Math.abs(cr) < .5 ? 's' : cr > 0 ? 'l' : 'r'; // left = towards +x when driving +z
          if (!pass) { if (way === 's' && (b.n === a.n ? b.k !== a.k : a.k > 0)) continue; if (way === 'r' && (a.k !== a.n - 1 || b.k !== b.n - 1)) continue; if (way === 'l' && (a.k !== 0 || b.k !== 0)) continue; }
          this._turn(n, a, b, way);
        }
      }
    }
    const ts = n.in.flatMap((l) => l.next); for (const t of ts) t.conf = new Set();
    for (let i = 0; i < ts.length; i++) for (let j = 0; j < i; j++) { const p = ts[i], q = ts[j]; if (p.a === q.a) continue; let hit = false; for (let u = 0; u < p.pts.length && !hit; u += 3) for (let v = 0; v < q.pts.length; v += 3) if ((p.pts[u] - q.pts[v]) ** 2 + (p.pts[u + 1] - q.pts[v + 1]) ** 2 < 7.6) { hit = true; break; } if (hit) { p.conf.add(q); q.conf.add(p); } }
  }
  _turn(n, a, b, way) {
    const x0 = a.x0 + a.hx * a.len, z0 = a.z0 + a.hz * a.len, x3 = b.x0, z3 = b.z0; let x1, z1, x2, z2;
    if (way === 's') { const d = Math.hypot(x3 - x0, z3 - z0) * .4; x1 = x0 + a.hx * d; z1 = z0 + a.hz * d; x2 = x3 - b.hx * d; z2 = z3 - b.hz * d; }
    else { const ix = a.hx ? x3 : x0, iz = a.hx ? z0 : z3, k = .56; x1 = x0 + (ix - x0) * k; z1 = z0 + (iz - z0) * k; x2 = x3 + (ix - x3) * k; z2 = z3 + (iz - z3) * k; }
    const N = 20, pts = []; let L = 0, px, pz; for (let i = 0; i <= N; i++) { const t = i / N, s = 1 - t, x = s * s * s * x0 + 3 * s * s * t * x1 + 3 * s * t * t * x2 + t * t * t * x3, z = s * s * s * z0 + 3 * s * s * t * z1 + 3 * s * t * t * z2 + t * t * t * z3; if (i) L += Math.hypot(x - px, z - pz); px = x; pz = z; pts.push(x, z, L); }
    const t = { turn: way, node: n, a, b, pts, len: L, cars: [], next: [b], vmax: way === 's' ? 12 : clamp(Math.sqrt(2.3 * L / 1.57), 3.8, 7.5) }; this.turns.push(t); a.next.push(t);
  }
  /** Point at distance d along a path. */
  at(p, d, o) {
    if (p.lane) { o.x = p.x0 + p.hx * d; o.z = p.z0 + p.hz * d; o.y = p.seg.bridge ? bridgeY(o.x) : 0; return o; }
    const q = p.pts; let i = 3; while (i < q.length - 3 && q[i + 2] < d) i += 3; const k = (d - q[i - 1]) / (q[i + 2] - q[i - 1]); o.x = q[i - 3] + (q[i] - q[i - 3]) * k; o.z = q[i - 2] + (q[i + 1] - q[i - 2]) * k; o.y = 0; return o;
  }
}

const MIX = [['sedan', 26], ['taxi', 15], ['suv', 20], ['van', 14], ['classic', 11], ['sports', 5], ['police', 4], ['bus', 5]], PARKED = [['sedan', 32], ['suv', 26], ['van', 16], ['classic', 14], ['sports', 6], ['taxi', 6]];
const pick = (list, r) => { let s = 0; for (const [, w] of list) s += w; r *= s; for (const [n, w] of list) if ((r -= w) <= 0) return n; return list[0][0]; };
const CYCLE = 40; // seconds: green one way, amber, all red, and the same for the other

export class CityTraffic {
  constructor(fleet, { dress, footprints, moving = 34, parked = 150, radius = 240 } = {}) {
    this.fleet = fleet; this.net = new RoadNet(); this.cars = []; this.R = rng(77); this.want = moving; this.maxParked = parked; this.radius = radius; this.mode = 'flow'; this.time = 0; this.obstacles = []; this.signals = dress?.signals || [];
    this.onHonk = null; this.closed = new Set(); this._bitmap(footprints || []); this._parking(dress?.bays || [], dress); this._lamps();
  }
  /** Which 3 m squares have a building on them (cars only appear where a building hides them). */
  _bitmap(fs) { this.bx = -345; this.bz = -545; this.bw = 210; this.bh = 330; const b = this.bits = new Uint8Array(this.bw * this.bh); for (const f of fs) if (f.h > 5) for (let i = Math.floor((f.cx - f.hx - this.bx) / 3); i <= (f.cx + f.hx - this.bx) / 3; i++) for (let j = Math.floor((f.cz - f.hz - this.bz) / 3); j <= (f.cz + f.hz - this.bz) / 3; j++) if (i >= 0 && j >= 0 && i < this.bw && j < this.bh) b[j * this.bw + i] = 1; }
  hidden(x, z, cx, cz) { const d = Math.hypot(x - cx, z - cz), n = Math.ceil(d / 2.6); let h = 0; for (let k = 2; k < n - 1; k++) { const i = Math.floor((cx + (x - cx) * k / n - this.bx) / 3), j = Math.floor((cz + (z - cz) * k / n - this.bz) / 3); if (i >= 0 && j >= 0 && i < this.bw && j < this.bh && this.bits[j * this.bw + i] && ++h > 1) return true; } return false; }

  // ------------------------------------------------------------ parked cars
  _parking(bays, dress) {
    const R = rng(1203), S = this.spots = []; const add = (x, z, rot, y, p) => { if (R() > p) return; const type = pick(PARKED, R()), T = this.fleet.types?.[type]; if (dress?.blocked?.(x, z, T?.hx || .95, (T?.hz || 2.4) + .1, rot)) return; S.push({ x: x + (R() - .5) * .25, z: z + (R() - .5) * .3, y, rot: rot + (R() - .5) * .05 + (y > .1 && R() < .25 ? Math.PI : 0), type, c: Math.floor(R() * 12), car: null, off: false }); };
    for (const b of bays) add(b.x, b.z, b.rot, .15, b.full);
    for (const s of SEGS) if (s.kind === 2 && s.hw > 5.2) { const L = s.a1 - s.a0; for (const side of [1, -1]) for (let d = 14 + 3.1; d < L - 14 - 3; d += 6.2) { const u = side * (s.hw - 1.12); add(s.along === 'z' ? s.c + u : s.a0 + d, s.along === 'z' ? s.a0 + d : s.c + u, s.along === 'z' ? (side < 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2, 0, .58); } }
    this.cells = new Map(); for (const p of S) { const k = this._k(p.x, p.z); (this.cells.get(k) || this.cells.set(k, []).get(k)).push(p); }
  }
  _k(x, z) { return (Math.floor(x / 40) + 50) * 1000 + Math.floor(z / 40) + 50; }
  /** Give the nearest parking spots a car from the pool; called when the player has moved on a bit. */
  park(x, z, R = 190) {
    const near = []; for (let i = Math.floor((x - R) / 40); i <= (x + R) / 40; i++) for (let j = Math.floor((z - R) / 40); j <= (z + R) / 40; j++) for (const p of this.cells.get((i + 50) * 1000 + j + 50) || []) { p.d = Math.hypot(p.x - x, p.z - z); if (p.d < R) near.push(p); else if (p.off && p.d > 150) p.off = false; }
    near.sort((a, b) => a.d - b.d); near.length = Math.min(near.length, this.maxParked); const keep = new Set(near);
    for (const p of this._parked || []) if (!keep.has(p) && p.car) { if (p.car.state === 'parked') this.fleet.remove(p.car); p.car = null; }
    for (const p of near) if (!p.car && !p.off) { const c = this.fleet.add(p.type, p.x, p.y, p.z, p.rot, p.type === 'taxi' || p.type === 'police' ? [1, 1, 1] : this.paint(p.c)); if (!c) break; c.state = 'parked'; c.spot = p; p.car = c; }
    this._parked = keep;
  }
  paint(i) { return this.colours[i % this.colours.length]; }

  // ------------------------------------------------------------ signals
  phase(n, t = this.time) { if (n.dark > this.time) return ['-', '-']; const p = ((t / CYCLE + n.off) % 1) * CYCLE; return p < 15 ? ['g', 'r'] : p < 18 ? ['a', 'r'] : p < 20 ? ['r', 'r'] : p < 35 ? ['r', 'g'] : p < 38 ? ['r', 'a'] : ['r', 'r']; } // [z, x]
  light(n, axis) { return n.sig ? this.phase(n)[axis === 'z' ? 0 : 1] : 'g'; }
  /** A signal with its wiring cut: the crossing goes dark for a while and everybody has to stop and look. */
  dark(prop, secs = 26) { for (const s of this.signals) if (s.prop === prop) { s.nd.dark = this.time + secs; return s.nd; } return null; }
  _lamps() {
    const S = this.signals; this.lampAt = []; const g = new THREE.CircleGeometry(.115, 12).rotateY(Math.PI / 2), m = new THREE.MeshBasicMaterial({ toneMapped: true }), im = this.lamps = new THREE.InstancedMesh(g, m, Math.max(1, S.length * 3)); im.frustumCulled = false; im.name = 'signal-lamps'; im.count = S.length * 3;
    for (const s of S) s.nd = this.net.nodes[s.node.i]; this._lampKey = '';
  }
  _lampUpdate() {
    let key = ''; const st = new Map(); for (const n of this.net.nodes) if (n.sig) { const p = this.phase(n).join(''); st.set(n, p); key += p; } let gone = 0; for (const s of this.signals) if (s.prop.gone) gone++; key += gone; if (key === this._lampKey) return; this._lampKey = key;
    const im = this.lamps, m = new THREE.Matrix4(), h = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color(), COL = { g: [.25, 2.6, 1.1], a: [3, 1.5, .12], r: [3.2, .16, .1], '-': [.05, .05, .055] }; let i = 0;
    for (const s of this.signals) { const l = st.get(s.nd)[s.axis === 'z' ? 0 : 1], k = l === 'g' ? 0 : l === 'a' ? 1 : 2; m.compose(v.set(s.x, s.prop.y, s.z), q.setFromEuler(e.set(0, s.prop.rot, 0)), one); for (const [x, y, z] of HEADS) { h.makeTranslation(x, y + .18 + k * .33, z).premultiply(m); if (s.prop.gone) h.makeScale(0, 0, 0); im.setMatrixAt(i, h); im.setColorAt(i++, c.setRGB(...COL[l])); } }
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------ driving
  /** Fill the streets around a place at once, seen or not (black screen, camera cut): far cars go, new ones appear. */
  refill(x, z) { for (const c of [...this.cars]) if (this.closed.has(c.path.lane ? c.path : c.path.b) || Math.hypot(c.x - x, c.z - z) > this.radius * .8) this._drop(c); this._pop = false; this._px = undefined; }
  setMode(m) { this.mode = m; if (m === 'off') for (const c of [...this.cars]) this._drop(c); }
  _drop(c) { this._leave(c); this.cars.splice(this.cars.indexOf(c), 1); this.fleet.remove(c); }
  _leave(c) { for (const p of [c.path, ...c.prev]) { const i = p.cars.indexOf(c); if (i >= 0) p.cars.splice(i, 1); } if (c.res) { c.res.node.res.delete(c); c.res = null; } }
  /** Take a moving car out of the traffic (physics has it now). */
  release(c) { if (c.state === 'drive') { this._leave(c); const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1); } else if (c.spot) { c.spot.off = true; c.spot.car = null; c.spot = null; } c.state = 'loose'; c.brake = 0; }
  _choose(l, bus) {
    const o = l.next.filter((t) => !this.closed.has(t.b) && !(t.b.to.exit && this.R() < .55)); const L = o.length ? o : l.next; if (!L.length) return null; let s = 0; const w = L.map((t) => { const v = (t.turn === 's' ? 3 : 1) * (bus && (!t.b.bus || t.turn === 'r') ? .02 : 1) * (t.b.cars.length > 6 ? .3 : 1); s += v; return v; }); let r = this.R() * s; for (let i = 0; i < L.length; i++) if ((r -= w[i]) <= 0) return L[i]; return L[0];
  }
  spawn(l, s, type) {
    const T = this.fleet.types[type], c = this.fleet.add(type, 0, 0, 0, 0, type === 'taxi' || type === 'police' ? [1, 1, 1] : type === 'bus' ? null : this.paint(Math.floor(this.R() * 12)), this.R); if (!c) return null;
    Object.assign(c, { state: 'drive', path: l, s, prev: [], res: null, next: this._choose(l, type === 'bus'), mood: .85 + this.R() * .3, len: T.hz * 2, acc: 0, wait: 0, stopT: 0, honkT: 0, off: 0, offT: 0, steer: 0, spin: 0, blockedBy: null, spot: null }); c.v = Math.min(l.vmax, T.vmax) * .7;
    let i = l.cars.findIndex((o) => o.s < s); if (i < 0) i = l.cars.length; l.cars.splice(i, 0, c); this.cars.push(c); this._place(c, 0); return c;
  }
  _free(l, s, len) { for (const o of l.cars) if (o.s - o.len < s + 7 && o.s > s - len - 7) return false; for (const p of l.next) for (const o of p.cars) if (o.s - o.len < 2 && l.len - s < 9) return false; return s > len + 1 && s < l.len - 2; }
  populate(x, z, cx = x, cz = z, first = false) {
    const N = this.want; let tries = first ? 900 : 14;
    while (this.cars.length < N && tries-- > 0) {
      let r = this.R() * this.net.total, l; for (l of this.net.lanes) if ((r -= l.w) <= 0) break; if (this.closed.has(l)) continue; const type = pick(MIX, this.R()); if (type === 'bus' && !l.bus) continue; if (Math.abs(l.along === 'z' ? l.x0 - x : l.z0 - z) > 24 && this.R() > (first ? .22 : .3)) continue; const len = this.fleet.types[type].hz * 2, s = len + 2 + this.R() * Math.max(0, l.len - len - 6); this.net.at(l, s, A); const d = Math.hypot(A.x - x, A.z - z); if (d > this.radius || (!first && d < 55)) continue; if (!first && d < 200 && !l.seg.tunnel && !this.hidden(A.x, A.z, cx, cz)) continue; if (this._free(l, s, len)) this.spawn(l, s, type);
    }
  }
  /** Position `back` metres behind the front bumper, across the paths already driven. */
  _sample(c, back, o) { let p = c.path, d = c.s - back, i = 0; while (d < 0 && i < c.prev.length) { p = c.prev[i++]; d += p.len; } return this.net.at(p, d, o); }
  _place(c, dt) {
    const T = c.T, f = T.hz - T.ty[0], r = T.hz - T.ty[1]; this._sample(c, f, A); this._sample(c, r, B); this._sample(c, Math.max(0, f - 1.2), C); // axles: ty = [front +z, rear −z]
    let dx = A.x - B.x, dz = A.z - B.z, L = Math.hypot(dx, dz) || 1, yaw = Math.atan2(dx, dz); const h = Math.atan2(C.x - A.x, C.z - A.z), st = Math.atan2(Math.sin(h - yaw), Math.cos(h - yaw)); c.steer += (clamp(st * 1.5, -.55, .55) - c.steer) * Math.min(1, dt * 7);
    if (c.offT || c.off) { c.off += (c.offT - c.off) * Math.min(1, dt * 1.1); if (Math.abs(c.off) < .01 && !c.offT) c.off = 0; yaw += clamp((c.offT - c.off) * .12, -.25, .25); }
    const k = -T.ty[1] / L; c.x = B.x + dx * k + Math.cos(yaw) * c.off; c.z = B.z + dz * k - Math.sin(yaw) * c.off; c.y = B.y + (A.y - B.y) * k; c.yaw = yaw; c.pitch = -Math.atan2(A.y - B.y, L) - c.acc * .0035; c.roll = clamp(c.steer * c.v * .012, -.03, .03); c.spin += c.v * dt / T.R; c.moved = true;
  }
  /** dt in seconds; f = focus (player) and cam in city coordinates. */
  update(dt, f, cam) {
    this.time += dt; this._lampUpdate(); if (this.mode === 'off') return;
    if (this._px === undefined || Math.hypot(f.x - this._px, f.z - this._pz) > 9) { this._px = f.x; this._pz = f.z; this.park(f.x, f.z); }
    if (this._fx !== undefined && Math.hypot(f.x - this._fx, f.z - this._fz) > 90) this.refill(f.x, f.z); this._fx = f.x; this._fz = f.z; // somewhere else at once (a cut, a jump in the story)
    if (!this._pop) { this._pop = true; this.populate(f.x, f.z, cam.x, cam.z, true); } else this.populate(f.x, f.z, cam.x, cam.z);
    if (dt <= 0) return; const steps = dt > .05 ? 2 : 1; for (let k = 0; k < steps; k++) this._step(dt / steps, f, cam);
  }
  _step(dt, f, cam) {
    const net = this.net;
    for (let q = this.cars.length - 1; q >= 0; q--) {
      const c = this.cars[q], P = c.path, T = c.T, end = P.len - c.s, d2 = (c.x - f.x) ** 2 + (c.z - f.z) ** 2;
      if ((d2 > (this.radius + 45) ** 2 && !P.seg?.bridge) || (P.seg?.bridge && d2 > 520 ** 2) || (c.wait > 25 && d2 > 3600 && this.hidden(c.x, c.z, cam.x, cam.z))) { this._drop(c); continue; }
      if (c.stuck > 0) { c.stuck -= dt; c.v = c.acc = 0; c.brake = 1; continue; }
      let v0 = Math.min(P.vmax, T.vmax * 1.05) * c.mood, gap = 1e3, dv = 0; const see = (g, ov) => { if (g < gap) { gap = g; dv = c.v - ov; } };
      // who is ahead
      const i = P.cars.indexOf(c); if (i > 0) { const o = P.cars[i - 1]; see(o.s - o.len - c.s, o.v); }
      else if (P.lane) {
        for (const t of P.next) { const o = t.cars[t.cars.length - 1]; if (o && (t === c.next || o.s - o.len < 3)) see(end + o.s - o.len, o.v); }
        if (c.next && end + c.next.len < 45) { const o = c.next.b.cars[c.next.b.cars.length - 1]; if (o && !c.next.cars.length) see(end + c.next.len + o.s - o.len, o.v); }
      } else { const o = P.b.cars[P.b.cars.length - 1]; if (o) see(end + o.s - o.len, o.v); }
      // slow for the turn ahead, and stop at the line unless the crossing is ours
      if (P.lane && c.next) {
        const t = c.next; v0 = Math.min(v0, Math.sqrt(t.vmax ** 2 + 4.4 * Math.max(0, end - 1)));
        if (!c.res) { const need = c.v * c.v / 6.5 + 2.5; if (end < need + 6 && end > -.5 && (i <= 0 || P.cars[i - 1].res)) { if (this._may(c, t, end, need)) { c.res = t; t.node.res.add(c); } } if (!c.res && end < 60) see(end + 1.0, 0); }
      } else if (P.turn && c.v < 1 && gap > 20) v0 = P.vmax;
      // people, wrecks and whatever else is in the road
      let block = null; if (d2 < 110 * 110) for (const o of this.obstacles) { const x = o.x - c.x, z = o.z - c.z, hx = Math.sin(c.yaw + c.steer * .55), hz = Math.cos(c.yaw + c.steer * .55), a = x * hx + z * hz - T.hz, l = x * hz - z * hx; if (a > -T.hz && a < 24 && Math.abs(l) < T.hx + o.r + .25 && Math.abs((o.y || 0) - c.y) < 2.2) { const g = a - o.r - .6; if (g < gap) { see(Math.max(g, .05), Math.max(0, (o.vx || 0) * hx + (o.vz || 0) * hz)); block = o; block.lat = l; } } }
      const s0 = 1.9, ss = s0 + Math.max(0, c.v * 1.15 + c.v * dv / (2 * Math.sqrt(T.acc * 3.6))), a = this.mode === 'halt' ? -4 : T.acc * (1 - (c.v / Math.max(v0, .5)) ** 4 - (ss / Math.max(gap, .1)) ** 2);
      c.acc = clamp(a, -8.5, T.acc); c.v = Math.max(0, c.v + c.acc * dt); if (gap < .4) c.v = 0; c.brake = c.acc < -.9 || c.v < .15 ? 1 : 0; c.s += c.v * dt; c.wait = c.v < .15 ? c.wait + dt : 0; c.stopT = c.v < .3 && P.lane && end < 3.5 ? c.stopT + dt : c.v > 2 ? 0 : c.stopT;
      // blocked by someone: honk, then steer around if it is a wreck and there is room
      if (block && c.v < 1) { c.honkT -= dt; if (c.honkT <= 0) { if (c.honkT > -50) this.onHonk?.(c); c.honkT = 2.2 + this.R() * 4; } if (block.still && c.wait > 2.5 && !c.offT) { const side = block.lat > 0 ? -1 : 1, need = T.hx + block.r + .5 - Math.abs(block.lat); if (need < 4.4) { c.offT = side * need; c.offD = 14; } } } else if (!block) c.honkT = Math.min(c.honkT, .9);
      if (c.offT) { c.offD -= c.v * dt; if (c.offD <= 0 && !block) c.offT = 0; }
      // on to the next path
      if (c.s >= P.len) {
        if (P.lane && !c.next) { this._drop(c); continue; }
        if (P.lane && !c.res) { c.s = P.len - .01; c.v = 0; } else { const N = P.lane ? c.next : P.b; c.s -= P.len; const j = P.cars.indexOf(c); if (j >= 0) P.cars.splice(j, 1); N.cars.push(c); c.prev.unshift(P); if (c.prev.length > 3) c.prev.length = 3; c.path = N; if (N.lane) c.next = N.to.exit ? null : this._choose(N, c.type === 'bus'); }
      }
      if (c.res && c.path.lane && c.path === c.res.b && c.s > c.len * .8) { c.res.node.res.delete(c); c.res = null; }
      this._place(c, dt);
    }
  }
  /** May this car enter the crossing now? */
  _may(c, t, end, need) {
    const n = t.node, axis = c.path.along, dead = n.dark > this.time; if (n.sig && !dead) { const ph = this.phase(n), l = ph[axis === 'z' ? 0 : 1], last = t.turn === 'l' && c.wait > 3 && end < 2 && ph[0] !== 'g' && ph[1] !== 'g'; if (last) { for (const o of n.res) if (t.conf.has(o.res)) return false; return true; } if (l === 'r' || (l === 'a' && end > c.v * c.v / 12)) return false; } else if ((dead || axis !== n.major) && (c.stopT < .5 || end > 3.5)) return false;
    if (t.turn !== 's' && c.wait < 9) { this.net.at(t.b, 2.5, C); for (const o of this.obstacles) if (o.path && Math.abs(o.x - C.x) < 5.2 && Math.abs(o.z - C.z) < 5.2) return false; } /* people on the crossing go first */
    for (const o of n.res) if (o.res === t ? false : t.conf.has(o.res)) return false;
    const last = t.b.cars[t.b.cars.length - 1]; let room = last ? last.s - last.len : 99; for (const o of t.cars) room -= o.len + 2; if (last && last.v < 3 && room < c.len + 3) return false; // don't block the box
    if (dead) { for (const l of n.in) { const o = l.cars[0]; if (l !== c.path && o && !o.res && o.next && o.stopT > c.stopT + .3 && t.conf.has(o.next)) { const q = o.next.b.cars, e = q[q.length - 1]; if (!(e && e.v < 1 && e.s - e.len < o.len + 3)) return false; } } return true; } /* lights out: whoever stopped first goes first */
    // give way: to oncoming traffic when turning left, to the main road at a stop sign
    if (t.turn === 'l' || (!n.sig && axis !== n.major)) for (const l of n.in) { if (l === c.path || (l.seg === c.path.seg && l.dir === c.path.dir)) continue; if (n.sig && l.along !== axis) continue; const o = l.cars[0]; if (!o || o.res || !o.next || !t.conf.has(o.next)) continue; const g = l.len - o.s; if (g < 6 + o.v * 3.2 && (o.v > 1.5 || (n.sig && o.wait < 1)) ) return false; }
    return true;
  }
}
/** Lens centres of the three heads on a signal post (prop space): x just in front of the lens. */
const HEADS = [[.155, 5.0, 4.7], [.155, 5.0, 2.6], [.155, 3.0, .26]];
CityTraffic.prototype.colours = [[.82, .82, .80], [.60, .62, .64], [.30, .32, .34], [.055, .06, .07], [.03, .06, .17], [.10, .22, .42], [.40, .035, .03], [.05, .16, .09], [.55, .46, .33], [.12, .30, .30], [.66, .30, .06], [.20, .07, .06]];
