// The city's people as a crowd: they walk the pavements, wait at crossings, sit on benches and at café tables, chat, film
// whatever is going on, get out of the way, run from trouble, and are thrown about and get up again when something hits
// them (nobody is ever badly hurt). City coordinates inside; the methods the physics calls take world coordinates.
import * as THREE from 'three';
import { MASK } from './people.js';
import { Walks, SQUARE } from './walks.js';
import { Ragdoll } from './ragdoll.js';
import { WEIGHT } from './physics.js';
import { Blobs } from './blobs.js';
import { CITY_Z, CURB, LADDERS, QUAY_X, WATER_Y, inCity, kerbDist, rng } from './plan.js';
import { LAKE } from './land.js';

const REACH = 80, GONE = 100, CELL = 40, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const P0 = { x: 0, z: 0 }, _p = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _fr = new THREE.Frustum(), _sp = new THREE.Sphere(new THREE.Vector3(), 1.5);
/** How a form comes across: some draw a crowd, some empty the street. */
const SCARY = { wildmutt: 1, fourarms: .45, diamondhead: .3, heatblast: .4, stinkfly: .6 };

export class Crowd {
  constructor(map, people, collision, { max = 48, near = 9, mid = 26, every = 1 } = {}) {
    this.map = map; this.people = people; this.col = collision; this.max = max; this.near = near; this.mid = mid; this.every = every; this.list = []; this.R = rng(9157); this.t = 0; this.frame = 0; this.road = []; this.quiet = []; this.mode = 'on'; this.phys = null; this.fx = null; this.seenForm = 'ben';
    this.walks = new Walks(map, collision); this._spots(); this.blobs = new Blobs(max + 12); map.group.add(people.mesh, this.blobs.mesh);
  }

  // ------------------------------------------------------------ places to be
  _spots() {
    this.spots = []; const add = (o, kind, x, z, yaw, more) => { const s = Math.sin(o.rot), c = Math.cos(o.rot), k = o.s; this._spot(kind, o.x + (c * x + s * z) * k, o.z + (c * z - s * x) * k, o.rot + yaw, { prop: o, y: o.y, ...more }); };
    for (const o of this.map.props.list) {
      if (o.type === 'bench') { const both = this.R() < .4; add(o, 'sit', both ? -.45 : 0, -.03, 0, { seat: .465, mate: both }); if (both) add(o, 'sit', .47, -.03, 0, { seat: .465, mate: true }); }
      else if (o.type === 'chair') add(o, 'sit', 0, 0, 0, { seat: .45, table: true }); else if (o.type === 'picnic') { add(o, 'sit', -.4, .68, Math.PI, { seat: .455, table: true }); add(o, 'sit', .4, -.68, 0, { seat: .455, table: true }); }
      else if (o.type === 'shelter') { add(o, 'bus', -1.15, .3, .15); add(o, 'bus', 1.2, .35, -.2); add(o, 'sit', .3, -.4, 0, { seat: .49 }); }
      else if (o.type === 'cart') { add(o, 'vendor', 0, -.88, 0); add(o, 'buyer', .25, 1.02, Math.PI); } else if (o.type === 'fruit') add(o, 'buyer', .3, .98, Math.PI);
    }
    for (let z = -430; z < 245; z += 13.7) if (z < -84 || z > -40) this._spot('view', QUAY_X - 1.75, z + this.R() * 5, Math.PI / 2 + (this.R() - .5) * .5); // leaning towards the water
    for (let i = 0; i < 5; i++) { const a = i * 1.26 + .4; this._spot('view', SQUARE.x + Math.sin(a) * 8.45, SQUARE.z + Math.cos(a) * 8.45, a + Math.PI); }
    for (const [x, z, y] of [[-7, 161, .3], [8, 157, -.4], [16, 163, -.6], [-17, 158, .5], [2, 164, 0], [-3, 169.5, .1], [12, 170.5, 2.8], [-11.5, 170, 3.4], [21, 158.5, -.9], [-23, 163, 1.1], [5.5, 171, 3.1]]) this._spot('view', x, z, y);
    this.cells = new Map(); for (const s of this.spots) { const k = Math.floor(s.x / CELL) * 4096 + Math.floor(s.z / CELL); (this.cells.get(k) || this.cells.set(k, []).get(k)).push(s); }
  }
  _spot(kind, x, z, yaw, more = {}) { const s = { kind, x, z, yaw, who: null, prop: null, ...more }; if (kind !== 'sit') for (const k of this.col.near(x, z + CITY_Z)) { if (k.step || (more.prop && k.prop === more.prop)) continue; const dx = x - k.x, dz = z + CITY_Z - k.z, d = k.r !== undefined ? Math.hypot(dx, dz) - k.r : Math.hypot(Math.max(0, Math.abs(dx * k.ux + dz * k.uz) - k.hx), Math.max(0, Math.abs(-dx * k.uz + dz * k.ux) - k.hz)); if (d < .24) return; } this.spots.push(s); }
  /** How busy a place is, 0–1: full in the shopping streets, quiet up in the residential streets and at the harbour. */
  density(x, z) { if (!inCity(x, z)) return z > 255 ? .5 : .12; if (z < -300) return .38; if (x < -250) return .45; if (Math.abs(x) < 60 && z > -190 && z < 175) return 1; if (x > 195) return .85; return .8; }
  _keepOut(x, z) { for (const q of this.quiet) if (Math.hypot(x - q.x, z - q.z) < q.r) return true; return false; }

  // ------------------------------------------------------------ who is around
  _new(want) { const p = this.people.take(this.R, want); if (!p) return null; const R = this.R, w = { p, R: R(), x: 0, y: 0, z: 0, v: 0, vx: 0, vz: 0, yaw: 0, state: 'walk', spot: null, path: null, s: 0, wait: 0, t: 0, act: 0, slow: 0, alarm: null, slide: null, out: null, sideK: 0, fear: 0, look: 0, lookT: 0, glance: 0, doll: null, dirty: true, unseen: 0, pf: (R() * 4) | 0, stuck: 0, bump: 0, mate: null }; const C = this.people.clips, k = p.old ? 'o' : p.fem ? 'f' : 'm', W = C.walk[k], U = C.run[k], H = p.J[1] * p.s; w.gait = C.all[W[Math.floor(R() * W.length)]]; w.dash = C.all[U[Math.floor(R() * U.length)]]; w.stand = C.stand[Math.floor(R() * C.stand.length)]; w.v0 = w.gait.speed * H * (.94 + R() * .14); w.v1 = w.dash.speed * H; w.gv = w.gait.speed * H; this.list.push(w); return w; }
  _drop(w) { if (w.doll) w.doll.dispose(); if (w.spot) w.spot.who = null; if (w.mate) w.mate.mate = null; this.people.drop(w.p); this.list.splice(this.list.indexOf(w), 1); }
  clear() { while (this.list.length) this._drop(this.list[0]); this._full = false; }
  /** Could the camera see this spot now? */
  _inView(x, z, y = .9) { _sp.center.set(x, y, z + CITY_Z); _sp.radius = 1.6; return _fr.intersectsSphere(_sp) && !(y < 3 && this.map.traffic.hidden(x, z, this.cx, this.cz)); }
  _clear(x, z, r = .75) { for (const w of this.list) if ((w.x - x) ** 2 + (w.z - z) ** 2 < r * r) return false; return !this._keepOut(x, z); }

  /** For scenes of the story: zones nobody walks into [{ x, z, r }] and onlookers who stay in their places [[x, z, yaw], …]. */
  stage(quiet = [], fixed = []) { this.quiet = quiet; this.fixed = fixed; for (const w of [...this.list]) if (w.fixed || this._keepOut(w.x, w.z)) this._drop(w); this._full = false; }
  _onlookers(f) {
    for (const q of this.fixed || []) { const [x, z, yaw] = q; if (Math.hypot(x - f.x, z - f.z) > REACH || this.list.some((w) => w.fixed === q)) continue; const w = this._new({}); if (!w) return; this._settle(w, { kind: 'watch', x, z, yaw, who: null, prop: null }); w.t = 1e9; w.fixed = q; }
  }
  _populate(f, first) {
    if (first) this._onlookers(f);
    const n = Math.round(this.max * this.density(f.x, f.z)); let tries = first ? 500 : 3; while (this.list.length < n && tries-- > 0) { const r = this.R(); if (r < .26) this._spawnSpot(f, first); else if (r < .34) this._spawnPair(f, first); else this._spawnWalk(f, first); }
  }
  _ok(x, z, f, first) { const d = Math.hypot(x - f.x, z - f.z); return d < REACH && d > (first ? 2.2 : 14) && (first || d > 74 || !this._inView(x, z)) && this._clear(x, z); }
  _pickLink(f) { const L = this.walks.near(f.x, f.z, REACH, this._L ||= []); const wt = (l) => { const u = clamp((f.x - l.x0) * l.dx + (f.z - l.z0) * l.dz, 0, l.L), d = Math.hypot(f.x - l.x0 - l.dx * u, f.z - l.z0 - l.dz * u); return Math.min(l.L, 60) * l.w * (1 + 1.8 * Math.exp(-((d / 32) ** 2))); }; let s = 0; /* most of them where the player is */ for (const l of L) if (l.kind !== 'cross' && !l.bad) s += wt(l); let r = this.R() * s; for (const l of L) if (l.kind !== 'cross' && !l.bad && (r -= wt(l)) <= 0) return l; return null; }
  _spawnWalk(f, first) {
    const l = this._pickLink(f); if (!l) return; const d = this.R() < .5 ? 1 : -1, lane = d > 0 ? l.right : 1 - l.right, s = this.R() * l.L; const q = l.lanes || Math.hypot(l.x0 + l.dx * s - f.x, l.z0 + l.dz * s - f.z) < REACH ? this.walks.at(l, lane, s, P0) : null; if (!q || l.bad || !this._ok(q.x, q.z, f, first)) return;
    const w = this._new({}); if (!w) return; w.x = q.x; w.z = q.z; w.path = { l, d, lane }; w.s = (d > 0 ? s : l.L - s) + 1; w.yaw = Math.atan2(l.dx * d, l.dz * d); w.v = w.v0; this._ground(w, 0, true); this._bring(w); w.p.play(w.gait.name, { fade: 0, at: this.R() });
    if (l.kind === 'park' && !w.p.old && this.R() < .4) w.jog = true;
  }
  /** What they have with them. */
  _bring(w) { const p = w.p, r = this.R(), P = this.people; w.has = null; if (r < .10) { w.has = 'call'; P.carry(p, 'call'); p.gesture('phone', { loop: true, mask: MASK.right, at: this.R() }); } else if (r < .17) { w.has = 'text'; P.carry(p, 'phone'); p.gesture('text', { loop: true, mask: MASK.arms }); w.v0 *= .84; } else if (r < .28) { w.has = 'cup'; P.carry(p, 'cup'); p.gesture('cup', { loop: true, mask: MASK.right }); } else if (r < .42 && p.L.back !== 'sling') P.carry(p, p.fem || r < .33 ? 'tote' : 'case'); p.ow = p.overOn ? 1 : 0; }
  _empty(w) { if (w.has) { w.has = null; this.people.carry(w.p, null); w.p.gesture(null); w.dirty = true; } }
  _spawnSpot(f, first) {
    let s = null; for (let i = 0; i < 6 && !s; i++) { const u = this.R() * 2 - 1, v = this.R() * 2 - 1, L = this.cells.get(Math.floor((f.x + u * Math.sqrt(Math.abs(u)) * REACH) / CELL) * 4096 + Math.floor((f.z + v * Math.sqrt(Math.abs(v)) * REACH) / CELL)); if (L) s = L[Math.floor(this.R() * L.length)]; } if (!s || s.who || !this._good(s) || !this._ok(s.x, s.z, f, first)) return;
    const w = this._new({ back: s.kind === 'sit' ? null : undefined, body: s.kind === 'sit' && this.R() < .5 ? 'vest' : undefined }); if (w) this._settle(w, s);
  }
  _good(s) { const o = s.prop; return !o || (!o.gone && !o.loose && !o.broken); }
  /** Take up a place: seat, bus stop, stall, view. */
  _settle(w, s) {
    const p = w.p, R = this.R; w.state = 'spot'; w.spot = s; s.who = w; w.x = s.x; w.z = s.z; w.yaw = s.yaw; w.v = w.vx = w.vz = 0; w.t = 25 + R() * 70; w.act = 0; this._ground(w, 0, true); if (s.y !== undefined) w.y = s.y;
    if (s.kind === 'sit') { p.seat = s.seat; p.play('sit', { fade: 0, at: R() }); } else p.play(w.stand, { fade: 0, at: R() }); this._idle(w);
  }
  _spawnPair(f, first) { // two people chatting by the house fronts
    const l = this._pickLink(f); if (!l || l.kind === 'park' || l.kind === 'cross') return; const s = 4 + this.R() * Math.max(1, l.L - 8), side = l.kind === 'side' ? 1 : this.R() < .5 ? 0 : 1, q = this.walks.at(l, side, s, P0); if (l.bad) return; const x = q.x + l.nx * .18, z = q.z + l.nz * .18; if (!this._ok(x, z, f, first)) return;
    const A = this._new({}); if (!A) return; const B = this._new({}); if (!B) { this._drop(A); return; } const g = .46 + this.R() * .08, t = 20 + this.R() * 60; for (const [w, k] of [[A, -1], [B, 1]]) { w.x = x + l.dx * g * k; w.z = z + l.dz * g * k; w.yaw = Math.atan2(-l.dx * k, -l.dz * k) + (this.R() - .5) * .3; w.state = 'chat'; w.t = t; w.p.play(w.stand, { fade: 0, at: this.R() }); this._ground(w, 0, true); if (this._hits(w.x, w.z, .2)) w.bad = true; } A.mate = B; B.mate = A; A.talks = true; A.act = this.R() * 2; B.act = 0; if (A.bad || B.bad) { this._drop(A); this._drop(B); }
  }
  _hits(x, z, r) { _p.set(x, 0.2, z + CITY_Z); this.col.resolve(_p, r); return Math.hypot(_p.x - x, _p.z - CITY_Z - z) > .02; }

  // ------------------------------------------------------------ standing about
  /** Something new to do every now and then while staying in one place. */
  _idle(w) {
    const p = w.p, P = this.people, R = this.R, k = w.spot?.kind, r = R(); w.act = 5 + R() * 8; w.lookT = 0; const put = (what, clip, mask) => { P.carry(p, what); w.has = what; p.gesture(clip, { loop: true, mask }); w.dirty = true; };
    if (k === 'sit') { const m = w.spot.mate || w.spot.table; if (r < .3 && !(w.has && w.has !== 'phone')) put('phone', 'text', MASK.arms); else if (r < .5 && w.spot.table) put('cup', 'cup', MASK.right); else { if (w.has) this._empty(w); if (m && r > .72) { p.play('sitTalk', { fade: .5 }); w.act = 3 + R() * 4; return; } } p.play('sit', { fade: .5 }); return; }
    if (k === 'vendor') { p.play(r < .45 ? 'work' : w.stand, { fade: .4, loop: r >= .45 }); w.act = r < .45 ? 1.9 : 3 + R() * 5; return; }
    if (k === 'watch') { if (r < .5) put('phone', 'film', MASK.arms); else { this._empty(w); p.play(r < .62 ? 'talk2' : w.stand, { fade: .6 }); } return; }
    if (k === 'bus' && r < .4) { this._empty(w); p.play('bus1', { fade: .6, loop: false }); w.act = 9.4; return; }
    if (r < .32) put('phone', 'text', MASK.arms); else if (r < .42) put('call', 'phone', MASK.right); else if (r < .52 && k !== 'buyer') put('cup', 'cup', MASK.right); else if (k === 'view' && r < .66) put('phone', 'film', MASK.arms); else { this._empty(w); if (r > .9 && w.p.L.back !== 'sling') { p.play('fold', { fade: .6 }); return; } }
    p.play(w.stand, { fade: .6 });
  }
  _chat(w, dt) {
    const p = w.p, m = w.mate; if (!m || m.state !== 'chat') { w.state = 'walk'; w.t = 0; return this._rejoin(w); } w.t -= dt; w.act -= dt; w.look = wrap(Math.atan2(m.x - w.x, m.z - w.z) - w.yaw); if (w.t < 0) { w.mate = m.mate = null; for (const q of [w, m]) this._rejoin(q); return; }
    if (w.act > 0) return; if (w.talks) { w.talks = false; m.talks = true; m.act = .3; w.act = 99; p.play(w.stand, { fade: .5 }); } else if (w.act < -50 || w.act > 50) return; else { const r = this.R(); if (w.talkOn) { w.talkOn = false; w.talks = false; m.act = .2 + this.R() * .6; m.talkOn = false; w.act = 60; p.play(this.R() < .35 ? 'yes' : w.stand, { fade: .5 }); } else { w.talkOn = true; w.act = 3 + this.R() * 4.5; p.play(r < .62 ? 'talk' : r < .8 ? 'talk2' : 'guide', { fade: .4 }); } }
  }

  // ------------------------------------------------------------ on the move
  /** Back onto the walks from wherever they are. away: a point to get away from. */
  _rejoin(w, away) {
    if (w.spot) { this._up(w, w.spot); w.spot.who = null; w.spot = null; } w.p.seat = null; const c = this.walks.closest(w.x, w.z, 45); if (!c) { w.path = null; return false; } this.walks.lanes(c.l); let d = this.R() < .5 ? 1 : -1; if (away) { const dot = (w.x - away.x) * c.l.dx + (w.z - away.z) * c.l.dz; d = dot >= 0 ? 1 : -1; } w.path = { l: c.l, d, lane: d > 0 ? c.l.right : 1 - c.l.right }; w.s = d > 0 ? c.s : c.l.L - c.s; if (!away) w.state = 'walk'; return true;
  }
  _next(w, l, d) { // where to at the corner?
    const n = d > 0 ? l.b : l.a, away = w.fear > 0 ? w.from : null; let sum = 0; const C = this._c ||= []; C.length = 0;
    for (const q of n.links) { if (q === l || q.bad) continue; const o = q.a === n ? q.b : q.a; if (this._keepOut(o.x, o.z)) continue; let k = q.kind === 'cross' ? .7 : q.w > .5 ? q.w : .5; if (away) k = Math.exp(((o.x - away.x) ** 2 + (o.z - away.z) ** 2) ** .5 * .08); C.push(q, k); sum += k; }
    if (!C.length) return { l, d: -d, lane: d > 0 ? 1 - l.right : l.right }; let r = this.R() * sum, q = C[0]; for (let i = 0; i < C.length; i += 2) if ((r -= C[i + 1]) <= 0) { q = C[i]; break; } const e = q.a === n ? 1 : -1; return { l: q, d: e, lane: e > 0 ? q.right : 1 - q.right };
  }
  /** May they step onto this crossing now? */
  _go(w, l) {
    const T = this.map.traffic, r = l.road, n = T.net.nodes[r.node.i], need = (2 * r.hw + 1.4) / Math.max(.9, w.v0); if (T.mode === 'off') return true;
    if (n.sig && !(n.dark > T.time)) { const p = ((T.time / 40 + n.off) % 1) * 40, a = r.axis === 'x' ? p - 20 : p; return a > .4 && a < 18.6 - need; }
    if (w.wait < .5) return false; if (w.wait > 7) return true; const mx = (l.x0 + l.x1) / 2, mz = (l.z0 + l.z1) / 2; for (const c of T.cars) { if (c.v < .7) continue; const dx = mx - c.x, dz = mz - c.z, a = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw), b = Math.abs(dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)); if (a > -3 && a < 7 + c.v * 3 && b < r.hw + 2) return false; } return true;
  }
  /** Keep the point they walk towards a step or two ahead. */
  _aim(w) {
    const W = this.walks; let P = w.path, ahead = 1.15 + w.v * .32; for (let i = 0; i < 14; i++) {
      const l = P.l, s = Math.min(w.s, l.L); W.at(l, P.lane, P.d > 0 ? s : l.L - s, P0); if (this.quiet.length && this._keepOut(P0.x, P0.z)) { w.path = { l, d: -P.d, lane: 1 - P.lane }; w.s = Math.min(l.L, l.L - s + 1.2); w.nextP = w.hold = null; W.at(l, w.path.lane, w.path.d > 0 ? w.s : l.L - w.s, P0); return P0; } /* closed off: turn round */ if (w.hold || Math.hypot(P0.x - w.x, P0.z - w.z) > ahead) return P0; if (w.s < l.L) { w.s += .3; continue; }
      const N = w.nextP ||= this._next(w, l, P.d); W.lanes(N.l); if (N.l.bad) { w.nextP = null; if (++w.stuck > 6) return P0; continue; } if (N.l.kind === 'cross' && !(w.fear > 0 && this.R() < .02)) { const d = Math.hypot(P0.x - w.x, P0.z - w.z); if (d > .55) return P0; if (!this._go(w, N.l)) { if (!w.hold) { w.hold = N.l; w.wait = 0; } return P0; } }
      w.path = P = N; w.nextP = null; w.s = .1;
    } return P0;
  }
  _walk(w, dt, near) {
    if (w.slide) return; if (!w.path && !this._rejoin(w, w.fear > 0 ? w.from : null)) { w.v = 0; w.unseen += dt * 4; return; } const p = w.p, run = w.fear > 0 || w.jog;
    if (w.hold) { w.wait += dt; if (this._go(w, w.hold)) { w.hold = null; w.wait = 0; } else if (w.wait > 32) { w.hold = null; w.nextP = null; } }
    if (w.out && ((w.out.t -= dt) < 0 || Math.hypot(w.out.x - w.x, w.out.z - w.z) < .2)) w.out = null; const T = w.out || this._aim(w); let dx = T.x - w.x, dz = T.z - w.z, D = Math.hypot(dx, dz) || 1; dx /= D; dz /= D; const cross = w.path.l.kind === 'cross'; let v = run ? w.v1 * (w.jog && !(w.fear > 0) ? .82 : 1) : w.v0 * (w.hurry > 0 ? 1.16 : 1); if (cross && !run) { const n = this.map.traffic.net.nodes[w.path.l.road.node.i], q = n.sig && !(n.dark > this.map.traffic.time) && !this._green(n, w.path.l.road.axis); v *= q ? 1.4 : 1.07; }
    if (w.hold) { v = 0; dx = w.hold.dx * (w.hold.a === (w.path.d > 0 ? w.path.l.b : w.path.l.a) ? 1 : -1); dz = w.hold.dz * (w.hold.a === (w.path.d > 0 ? w.path.l.b : w.path.l.a) ? 1 : -1); }
    // give way: a step aside for whoever comes the other way, slow down behind someone slower
    const hx = Math.sin(w.yaw), hz = Math.cos(w.yaw); let side = 0; for (const o of near) {
      if (o === w || o.off) continue; const ox = o.x - w.x, oz = o.z - w.z, d2 = ox * ox + oz * oz, r = .27 + (o.r || .27); if (d2 > 9) continue; const d = Math.sqrt(d2) || .01, a = (ox * hx + oz * hz) / d, lat = -ox * hz + oz * hx, ov = (o.vx || 0) * hx + (o.vz || 0) * hz, rel = w.v - ov;
      if (d < r) { const k = (r - d) * (o.solid ? 1 : .5); w.x -= ox / d * k; w.z -= oz / d * k; if (o.solid && o.push) this._bumped(w, o, ox / d, oz / d); if (a > .55 && ov > -.2 && ov < v) v = Math.min(v, Math.max(0, ov + .15)); }
      if (a > .25 && Math.abs(lat) < r + .12 && rel > .05 && v > 0) { const k = (1 - d / 3) * Math.min(1, .35 + rel * .5); side += (Math.abs(lat) < .07 ? 1 : lat > 0 ? -1 : 1) * k * 1.25; if (ov > .15 && d < r + .5) v = Math.min(v, ov + .1); }
    }
    side = clamp(side, -1.1, 1.1); if (v > 0) { const rx = -dz, rz = dx; dx += rx * side; dz += rz * side; } const want = Math.atan2(dx, dz), diff = wrap(want - w.yaw); if (Math.abs(diff) > 1.1 && v > 0) v *= .4;
    const tr = run ? 6.5 : 3.6; w.yaw = wrap(w.yaw + clamp(diff * Math.min(1, dt * (run ? 9 : 6)), -tr * dt, tr * dt)); const acc = run ? 6 : 2.4; w.v += clamp(v - w.v, -4.2 * dt, acc * dt); w.vx = Math.sin(w.yaw) * w.v; w.vz = Math.cos(w.yaw) * w.v; const x0 = w.x, z0 = w.z; w.x += w.vx * dt; w.z += w.vz * dt;
    if (w.d2 < 2600) { _p.set(w.x, w.y + .1, w.z + CITY_Z); this.col.resolve(_p, .23); w.x = _p.x; w.z = _p.z - CITY_Z; } if (!cross && !run && w.path.l.kind === 'side' && kerbDist(w.x, w.z) < .16) { const l = w.path.l; w.x += l.nx * dt * 1.2; w.z += l.nz * dt * 1.2; }
    if (v > .3 && Math.hypot(w.x - x0, w.z - z0) < v * dt * .25) { w.stuck += dt; if (w.stuck > .4 && !w.out) { w.sideK = -(w.sideK || (w.R < .5 ? 1 : -1)); w.out = { x: w.x - dz * w.sideK * 1.1 - dx * .3, z: w.z + dx * w.sideK * 1.1 - dz * .3, t: 1 }; } /* round whatever is in the way */ if (w.stuck > 2.4) { w.stuck = 0; w.path = { l: w.path.l, d: -w.path.d, lane: 1 - w.path.lane }; w.s = Math.max(0, w.path.l.L - w.s + 1); w.nextP = w.hold = null; } } else w.stuck = Math.max(0, w.stuck - dt * .5);
    // legs
    const gait = run && w.v > w.gv * 1.35 ? w.dash : w.gait; if (w.v > (w.legs ? .16 : .34)) { const k = clamp(w.v / (gait.speed * p.J[1] * p.s), .5, 1.45); if (p.base !== gait) p.play(gait.name, { fade: w.legs ? .3 : .26, keep: w.legs, at: w.legs ? 0 : .02 }); p.rate = k; w.legs = true; } else if (w.legs || p.base === w.gait || p.base === w.dash) { w.legs = false; p.play(w.stand, { fade: .3, at: w.R }); }
    // eyes: both ways at the kerb, now and then a shop window, someone passing
    w.lookT -= dt; if (w.hold) w.look = Math.sin(this.t * 1.1 + w.R * 9) * .75; else if (w.has === 'text') w.look = 0; else if (w.lookT < 0) { w.lookT = 1.5 + this.R() * 4; w.glance = this.R() < .45 ? (this.R() - .5) * 1.5 : 0; } if (!w.hold && w.has !== 'text') w.look = w.glance;
    if (w.fear > 0) { w.fear -= dt; if (w.fear <= 0) { w.from = null; w.hurry = 9; if (!w.path) this._rejoin(w); w.state = 'walk'; } } if (w.hurry > 0) w.hurry -= dt;
  }
  _green(n, axis) { const p = ((this.map.traffic.time / 40 + n.off) % 1) * 40; return axis === 'x' ? p >= 20 && p < 38 : p < 18; }
  _ground(w, dt, snap) { const y = this.map.heightAt(w.x, w.z + CITY_Z, w.y + .7); w.y = snap ? y : w.y + (y - w.y) * Math.min(1, dt * 14); }

  // ------------------------------------------------------------ when something happens
  /** A bang at x, z: whoever is near enough runs, crouches down, or stops to look. */
  scare(x, z, r, k = 1, src = null) { for (const w of this.list) { if (w.doll || w.state === 'down' || w.state === 'rise' || w.swim) continue; const d = Math.hypot(w.x - x, w.z - z); if (d > r || w === src) continue; const s = k * (1 - d / r * .75), a = w.alarm; if (!a || a.k < s) w.alarm = { t: a ? Math.min(a.t, .3) : .08 + this.R() * .3 + d * .006, x, z, k: s, d }; } }
  _react(w, a) {
    const p = w.p, R = this.R; w.alarm = null; if (w.fear > 0 && w.state === 'flee') { w.fear = Math.max(w.fear, 3 + R() * 3); w.from = { x: a.x, z: a.z }; return; } const run = a.k > .22 + w.R * .35, far = Math.hypot(w.x - a.x, w.z - a.z); if (w.mate) { w.mate.mate = null; w.mate = null; }
    if (run && a.k > .3 && far < 16 && w.R > .8 && !p.L.body.match(/skirt|dress/) && w.state !== 'watch') { this._leave(w); this._empty(w); w.state = 'cower'; w.t = 2.5 + R() * 3; w.from = a; p.play('cower', { fade: .22, at: R() }); return; }
    if (run) { this._empty(w); this._leave(w); w.hold = w.nextP = null; w.state = 'flee'; w.jog = false; w.fear = 4.5 + R() * 5 + a.k * 3; w.from = { x: a.x, z: a.z }; this._rejoin(w, w.from); return; }
    if (w.state === 'spot' && w.spot.kind === 'sit') { w.look = clamp(wrap(Math.atan2(a.x - w.x, a.z - w.z) - w.yaw), -1, 1); w.act = Math.max(w.act, 3); return; } this._leave(w); w.state = 'watch'; w.t = 4 + R() * 7; w.from = { x: a.x, z: a.z }; w.act = 1.3 + R(); this._empty(w); p.play(w.p.fem ? 'gasp2' : 'gasp1', { fade: .2, loop: false, at: .12 });
  }
  /** Getting up from a seat: the body comes forward over the feet, or out to the side where a table is in the way. */
  _up(w, s) {
    if (s.kind !== 'sit') return; const c = Math.sin(s.yaw), k = Math.cos(s.yaw), T = s.table ? [[.6, 0], [-.6, 0], [0, -.7], [.75, -.4], [-.75, -.4]] : [[0, .62], [.3, .66], [-.3, .66], [.95, .2], [-.95, .2]];
    for (const [a, b] of T) { const x = k * a + c * b, z = -c * a + k * b; if (this._hits(w.x + x, w.z + z, .2)) continue; w.slide = { x, z, t: .42 }; w.p.play(w.stand, { fade: .34 }); return; }
  }
  _slide(w, dt) { const S = w.slide, k = Math.min(1, dt / S.t); w.x += S.x * k; w.z += S.z * k; S.x -= S.x * k; S.z -= S.z * k; S.t -= dt; w.v = w.vx = w.vz = 0; w.dirty = true; if (S.t <= .001) w.slide = null; }
  _leave(w) { if (w.spot) { this._up(w, w.spot); w.spot.who = null; w.spot = null; } w.p.seat = null; w.legs = false; }
  _watch(w, dt) { const a = Math.atan2(w.from.x - w.x, w.from.z - w.z), d = wrap(a - w.yaw); w.yaw = wrap(w.yaw + clamp(d * 5 * dt, -4 * dt, 4 * dt)); w.look = clamp(d, -.8, .8); w.v = w.vx = w.vz = 0; w.t -= dt; w.act -= dt; if (w.act < 0) { w.act = 99; if (w.R < .55) { this.people.carry(w.p, 'phone'); w.has = 'phone'; w.dirty = true; w.p.gesture('film', { loop: true, mask: MASK.arms }); } w.p.play(w.wave ? 'wave' + (1 + Math.floor(this.R() * 3)) : w.stand, { fade: .4, loop: !w.wave }); w.wave = false; } if (w.t < 0) { this._empty(w); w.from = null; w.state = 'walk'; this._rejoin(w); } }
  /** Someone runs into them. (ox, oz) points from the person to whoever it was. */
  _bumped(w, o, ox, oz) {
    const v = -((o.vx - w.vx) * ox + (o.vz - w.vz) * oz); if (v < 1.6 || w.bump > 0) return; w.bump = 1.4; const kick = v * Math.min(1, o.kg / 105); if (kick > 3.4) { const k = Math.min(9, kick * .95); this.knock(w, -ox * k, 1 + k * .24, -oz * k, { by: o }); return; }
    if (v > 3) { this._empty(w); w.x -= ox * .1; w.z -= oz * .1; w.p.play('chest', { fade: .08, loop: false }); w.legs = false; w.alarm = { t: .5, x: o.x, z: o.z, k: .16 + w.R * .3, d: 1 }; this.fx?.body(_p.set(w.x, w.y + 1.1, w.z + CITY_Z), .15); } else { w.glance = clamp(wrap(Math.atan2(ox, oz) - w.yaw), -1.1, 1.1); w.lookT = 1.6; }
  }
  /** Off their feet: v in m/s. */
  knock(w, x, y, z, { spin = 1, by = null } = {}) {
    if (w.doll) { _v.set(x, y, z); w.doll.push(_v, .8); return; } if (w.state === 'down') return; if (w.swim) { w.swim = null; w.wet = false; w.p.free = w.p.afloat = false; } void by; this._leave(w); this._empty(w); if (w.mate) { w.mate.mate = null; w.mate = null; } w.alarm = null; w.hold = w.nextP = null; const p = w.p; let n = 0; for (const q of this.list) if (q.doll) n++;
    if (this.phys?.world && n < 7) { p.x = w.x; p.y = w.y; p.z = w.z; p.yaw = w.yaw; w.doll = new Ragdoll(this.phys, p, { x, y, z }, { spin, group: this.phys.dollGroup }); w.state = 'doll'; } else { w.state = 'down'; w.t = 1.5 + this.R(); w.yaw = Math.atan2(-x, -z); w.kx = x * .4; w.kz = z * .4; p.play('hit', { fade: .1, loop: false }); p.free = true; p.gy = 0; }
    this.scare(w.x, w.z, 14, .45, w);
  }
  _fallen(w, dt) {
    const D = w.doll, p = w.p; D.sync(dt); w.x = D.x; w.z = D.z; w.vx = D.b[0]?.linvel().x || 0; w.vz = D.b[0]?.linvel().z || 0; w.v = 0; w.dirty = false; const g = this.map.heightAt(D.x, D.z + CITY_Z, D.y + .3); if (D.jolt > 2.4 && !(this.t - w.thud < .25)) { w.thud = this.t; this.fx?.body(_p.set(D.x, g + .05, D.z + CITY_Z), clamp(D.jolt / 12, .1, .7), D.y - g < .7); }
    const wy = inCity(D.x, D.z) ? null : this.map.waterAt(D.x, D.z + CITY_Z); if (wy !== null && D.y < wy + .05) { // into the water: under, then up again
      if (!w.wet) { w.wet = true; w.under = 0; this.fx?.splash?.(_p.set(D.x, wy, D.z + CITY_Z), .8); for (const b of D.b) { b.setLinearDamping(2.4); b.setAngularDamping(3); } } for (const b of D.b) b.setGravityScale(b.translation().y > wy - .25 ? .3 : -.42, true); w.under += dt; if (w.under > 1.25) this._surface(w, wy); return;
    }
    if ((D.still > .55 && D.age > .9) || D.age > 9) {
      const y = D.y - g, up = D.up > 0; if (y > 1.2 || !inCity(D.x, D.z) && y > .9) { if (D.age < 14) return; } const c = this.people.clips.all[up ? 'getup1' : 'getup2'], H = p.J[1]; if (!c.along) { const q = new Float32Array(88), h = new Float32Array(3); this.people.clips.sample(c, 0, false, q, h); p.play(c.name, { fade: 0, loop: false }); const s = [p.x, p.y, p.z, p.yaw, p.free]; p.x = p.y = p.z = p.yaw = 0; p.free = true; p.gy = 0; p.sw = 0; const Q = new Float32Array(88), T = new Float32Array(75); p.pose(0); p.world(Q, T); c.along = Math.atan2(T[12] - T[0], T[14] - T[2]); [p.x, p.y, p.z, p.yaw, p.free] = s; c.h0 = [h[0], h[2]]; }
      const yaw = wrap(D.along - c.along), k = Math.cos(yaw), m = Math.sin(yaw), hx = (p.J[0] + c.h0[0] * H) * p.s, hz = (p.J[2] + c.h0[1] * H) * p.s; w.yaw = p.yaw = yaw; w.x = p.x = D.x - (k * hx + m * hz); w.z = p.z = D.z - (k * hz - m * hx); w.y = p.y = this.map.heightAt(w.x, w.z + CITY_Z, D.y + .4); p.gy = 0; p.free = true; p.play(c.name, { fade: 0, loop: false, rate: 1.18 }); p.freeze(D.q, D.T, .6); D.dispose(); w.doll = null; w.state = 'rise'; w.dirty = true;
    }
  }
  /** The nearest way out of the water: a ladder on the quay, or the shore of the lake. */
  _wayOut(x, z) {
    if (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) < 1.7) { const a = Math.atan2((z - LAKE.z) / LAKE.rz, (x - LAKE.x) / LAKE.rx); return { x: LAKE.x + Math.cos(a) * LAKE.rx * 1.35, z: LAKE.z + Math.sin(a) * LAKE.rz * 1.35 }; }
    let b = null, m = 1e9; for (const l of LADDERS) { const d = Math.hypot(l.x + l.nx - x, l.z + l.nz - z); if (d < m) { m = d; b = l; } } return { x: b.x + b.nx * .75, z: b.z + b.nz * .75, l: b };
  }
  /** Head above the water again. */
  _surface(w, wy) {
    const D = w.doll, p = w.p; w.x = p.x = D.x; w.z = p.z = D.z; w.yaw = p.yaw = wrap(D.along); w.y = p.y = wy - 1.62 * p.s; p.gy = 0; p.free = p.afloat = true; p.play('tread', { fade: 0, at: this.R() }); p.freeze(D.q, D.T, .9); D.dispose(); w.doll = null; w.state = 'swim'; w.dirty = true; w.alarm = null; w.look = 0;
    w.swim = { o: this._wayOut(w.x, w.z), y: wy, t: 0, ph: 0, wait: 1 + this.R() * 1.4, k: 1.62, r: 0, far: 1e9, stuck: 0 }; this.fx?.wade(_p.set(w.x, wy, w.z + CITY_Z), .7);
  }
  /** In the water: get their breath back, breaststroke to the way out, up the ladder and over the edge. */
  _swim(w, dt) {
    const p = w.p, S = w.swim, o = S.o, l = o.l; S.t += dt; w.vx = w.vz = 0; w.alarm = null; w.look = 0; const turn = (to, r) => { const d = wrap(to - w.yaw); w.yaw = wrap(w.yaw + clamp(d * 2.6 * dt, -r * dt, r * dt)); return Math.abs(d); };
    if (S.ph < 2) { S.k += ((S.ph ? 1.40 : 1.39) - S.k) * Math.min(1, dt * 2.6); w.y = S.y - S.k * p.s + Math.sin(this.t * 1.7 + w.R * 9) * .035; if ((S.r -= dt) < 0) { S.r = S.ph ? 1.05 : 1.5; this.fx?.wade(_p.set(w.x + Math.sin(w.yaw) * .3, S.y, w.z + CITY_Z + Math.cos(w.yaw) * .3), S.ph ? .28 : .14); } }
    const dx = o.x - w.x, dz = o.z - w.z, d = Math.hypot(dx, dz), to = Math.atan2(dx, dz);
    if (S.ph === 0) { turn(to, 1.3); if (S.t > S.wait) { S.ph = 1; p.play('swim', { fade: .55, at: .7 }); } }
    else if (S.ph === 1) {
      const a = turn(to, 1.5), u = p.base?.name === 'swim' ? p.bt / p.base.dur % 1 : 0, g = (m, q) => Math.exp(-((((u - m + 1.5) % 1 - .5) / q) ** 2)), v = (.5 + .85 * g(.24, .15) + .4 * g(.8, .11)) * p.s * (a > .8 ? .3 : 1) * Math.min(1, d / .5 + .25); w.v = v;
      w.x += Math.sin(w.yaw) * v * dt; w.z += Math.cos(w.yaw) * v * dt; if (w.d2 < 3600) { _p.set(w.x, S.y + .15, w.z + CITY_Z); this.col.resolve(_p, .34); w.x = _p.x; w.z = _p.z - CITY_Z; }
      if (d < S.far - .1) { S.far = d; S.stuck = 0; } else if ((S.stuck += dt) > 6) w.unseen += dt * 4; // (hemmed in by boats: gone as soon as nobody looks)
      if (l ? d < .22 : this.map.heightAt(w.x, w.z + CITY_Z, w.y + 1) > S.y - .92 * p.s) { S.t = 0; if (l) { S.ph = 2; S.x = w.x; S.z = w.z; p.play('ladder', { fade: .6, rate: .9 }); } else this._ashore(w); }
    } else if (S.ph === 2) { // hand over hand
      turn(Math.atan2(-l.nx, -l.nz), 3); const e = Math.min(1, S.t / .7), f = e * e * (3 - 2 * e), off = .2 + .37 * p.s; w.x = S.x + (l.x + l.nx * off - S.x) * f; w.z = S.z + (l.z + l.nz * off - S.z) * f; if (e > .5) w.y += .45 * p.s * dt; if (!S.drip && w.y > S.y - .6) { S.drip = 1; this.fx?.wade(_p.set(w.x, S.y, w.z + CITY_Z), .5); }
      if (w.y > CURB - .42) { S.ph = 3; S.t = 0; S.x = w.x; S.z = w.z; S.h = w.y; p.afloat = p.free = false; p.play(w.gait.name, { fade: .5, rate: .62, at: .1 }); }
    } else { const e = Math.min(1, S.t / 1.15), f = e * e * (3 - 2 * e); w.x = S.x + (l.x - l.nx * .8 - S.x) * f; w.z = S.z + (l.z - l.nz * .8 - S.z) * f; w.y = S.h + (CURB - S.h) * Math.min(1, f * 1.9); turn(Math.atan2(-l.nx, -l.nz), 3); if (e >= 1) this._ashore(w); }
  }
  /** Dripping wet, and in a hurry to get home. */
  _ashore(w) { w.swim = null; w.wet = false; w.p.free = w.p.afloat = false; w.legs = false; w.v = 0; w.fear = 0; w.from = null; w.hurry = 16; w.drip = 9; this._rejoin(w); w.state = 'walk'; w.p.play(w.gait.name, { fade: .35, at: .1 }); w.legs = true; }
  _rise(w) { const p = w.p; if (!p.done) return; p.free = false; w.legs = false; p.play(w.stand, { fade: .35 }); w.state = 'flee'; w.fear = 3 + this.R() * 4; const h = this.hero; w.from = h ? { x: h.x, z: h.z } : { x: w.x - Math.sin(w.yaw), z: w.z - Math.cos(w.yaw) }; if (w.R < .3) { w.state = 'walk'; w.fear = 0; w.from = null; w.hurry = 12; } this._rejoin(w, w.from); }
  _down(w, dt) { const p = w.p; if (Math.abs(w.kx) + Math.abs(w.kz) > .01) { w.x += w.kx * dt; w.z += w.kz * dt; w.kx *= 1 - Math.min(1, dt * 3); w.kz *= 1 - Math.min(1, dt * 3); } w.t -= dt; if (w.t < 0) { p.play('getup1', { fade: .45, loop: false, rate: 1.18 }); w.state = 'rise'; } }

  // ------------------------------------------------------------ asked by the physics (world coordinates)
  blast(pos, r, power, { heat = 0, up = .45 } = {}) { const x = pos.x, z = pos.z - CITY_Z; let n = 0; for (const w of [...this.list]) { const dx = w.x - x, dz = w.z - z, d = Math.hypot(dx, dz); if (d > r * 1.05 || Math.abs(w.y + 1 - pos.y) > r) continue; const k = 1 - d / (r * 1.05) * .75, dv = Math.min(8.5, power * k / 230); if (dv < 1.1) { w.alarm = { t: .1, x, z, k: .5, d }; continue; } const l = d || 1; this.knock(w, dx / l * dv, 1 + dv * Math.min(.75, up + .12), dz / l * dv, { spin: 1.2 }); n++; } this.scare(x, z, heat ? 26 + r * 3 : 9 + r * 3, heat ? 1 : .55); return n; }
  strike(pos, dir, reach, power, { up = .25, width = .75, by = '' } = {}) {
    const x = pos.x, z = pos.z - CITY_Z; let hit = null; for (const w of [...this.list]) { const dx = w.x - x, dz = w.z - z, a = dx * dir.x + dz * dir.z, l = Math.abs(dx * dir.z - dz * dir.x); if (a < -.2 || a > reach + .25 || l > width + .25 || Math.abs(w.y - pos.y) > 1.8) continue; const dv = Math.min(8.5, power / 340), l0 = Math.hypot(dx, dz) || 1; if (!hit || a < hit.a) hit = { a, kind: 'person', o: w, point: new THREE.Vector3(w.x, w.y + 1.2, w.z + CITY_Z) };
      if (dv < 2.2) { if (w.doll || w.state === 'down') continue; this._empty(w); this._leave(w); w.x += dir.x * .12; w.z += dir.z * .12; w.p.play('chest', { fade: .06, loop: false }); w.alarm = { t: .42, x, z, k: by === 'ben' ? .5 : .8, d: 1 }; if (w.state !== 'flee') w.state = 'walk'; if (!w.path) this._rejoin(w); } else this.knock(w, (dir.x * .8 + dx / l0 * .2) * dv, 1 + dv * (up + .15), (dir.z * .8 + dz / l0 * .2) * dv); }
    if (hit) this.fx?.body(hit.point, .4); this.scare(x, z, 13, .4); return hit;
  }
  gust(pos, dir, range, power) { const x = pos.x, z = pos.z - CITY_Z; for (const w of [...this.list]) { const dx = w.x - x, dz = w.z - z, a = dx * dir.x + dz * dir.z, l = Math.abs(dx * dir.z - dz * dir.x); if (a < 0 || a > range || l > .7 + a * .45) continue; const k = 1 - a / range * .7, dv = power * k / 170; if (dv > 3.2) this.knock(w, dir.x * dv, 1.2, dir.z * dv, { spin: .7 }); else { w.x += dir.x * .25; w.z += dir.z * .25; w.alarm = { t: .2, x, z, k: .5, d: a }; } } this.scare(x, z, 12, .35); }
  goo(pos, r) { const x = pos.x, z = pos.z - CITY_Z; for (const w of this.list) if (Math.hypot(w.x - x, w.z - z) < r + .3 && !w.doll && w.state !== 'glued') { this._leave(w); this._empty(w); w.state = 'glued'; w.t = 7; w.p.play('fear2', { fade: .3, at: this.R() * .5 }); } this.scare(x, z, 9, .4); }

  /** Cars out of control, flying benches, falling lamps. */
  _hazards() {
    const P = this.phys, T = this.map.traffic; if (!P?.world) return; for (const w of this.list) { if (w.d2 > 3600 || w.doll || w.state === 'down') continue;
      for (const c of P.cars) { if (Math.abs(c.x - w.x) > 7 || Math.abs(c.z - w.z) > 7) continue; let vx, vz, vy = 0; if (c.state === 'loose' && c.rb) { const l = c.rb.linvel(); vx = l.x; vz = l.z; vy = l.y; } else if (c.state === 'drive') { vx = Math.sin(c.yaw) * c.v; vz = Math.cos(c.yaw) * c.v; } else continue; const sp = Math.hypot(vx, vz); if (sp < 1.6 && Math.abs(vy) < 2) continue; const q = P._onCar(c, w.x, w.y + .8, w.z); if (q.d > .3) { if (sp > 4 && q.d < 3.2 && c.state === 'loose') w.alarm ||= { t: .05, x: c.x, z: c.z, k: .8, d: q.d }; continue; } const k = Math.min(1, 8 / (sp + .1)); this.knock(w, vx * k * .9, 1.4 + Math.min(2.6, sp * .3), vz * k * .9, { spin: 1.3 }); if (c.state === 'drive') { c.v *= .25; T.onHonk?.(c); } break; }
      if (w.doll) continue; for (const o of P.loose) { const b = o.body; if (!b || b._live !== P.t || o.D.kg < 5) continue; const l = b.linvel(), a = b.angvel(), h = o.D.h * o.s, sp = Math.hypot(l.x, l.y, l.z), t = b.translation(), q = b.rotation(); if (sp < 2 && Math.hypot(a.x, a.y, a.z) * h < 4) continue; _v.set(0, 1, 0).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)); const e = clamp((w.x - t.x) * _v.x + (w.y + 1 - t.y) * _v.y + (w.z - t.z) * _v.z, 0, h), dx = w.x - t.x - _v.x * e, dy = w.y + 1 - t.y - _v.y * e, dz = w.z - t.z - _v.z * e; if (Math.hypot(dx, dz) > .55 || Math.abs(dy) > .95) continue; const m = Math.min(1, o.D.kg / 60), u = Math.min(6.5, (sp + Math.hypot(a.x, a.z) * e * .6) * (.35 + m * .6)); if (u > 2) { const n = Math.hypot(l.x, l.z) || 1; this.knock(w, l.x / n * u, 1.2, l.z / n * u); break; } }
    }
  }

  // ------------------------------------------------------------ every frame
  /** f: what matters (city), cam: the camera; hero: { x, y, z, vx, vz, r, form, on, speed } in city coordinates; others: people of the story standing about. */
  update(dt, f, camera, hero, others, cast) {
    this.t += dt; this.frame++; this.hero = hero; const L = this.list, cx = this.cx = camera.position.x, cz = this.cz = camera.position.z - CITY_Z, cy = camera.position.y; this.road.length = 0; if (this.mode === 'off') { if (L.length) this.clear(); this.blobs.begin(); this.blobs.end(); return; } const Bl = this.blobs; Bl.begin();
    _fr.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); if (this._fx !== undefined && Math.hypot(f.x - this._fx, f.z - this._fz) > 55) this.clear(); this._fx = f.x; this._fz = f.z; if (!this._full) { this._full = true; this._populate(f, true); } else this._populate(f, false);
    const kg = WEIGHT[hero?.form] || 45, N = this._near ||= []; N.length = 0; for (const w of L) if (!w.doll) N.push(w); if (hero?.on && hero.y < 3 + this.map.heightAt(hero.x, hero.z + CITY_Z, hero.y)) { const h = this._h ||= { solid: true, push: true }; h.x = hero.x; h.z = hero.z; h.vx = hero.vx; h.vz = hero.vz; h.r = Math.max(.12, hero.r); h.kg = kg; h.off = hero.form === 'greymatter'; N.push(h); } for (const o of others || []) N.push(o);
    if (dt > 0) this._hazards(); const fly = hero?.on && hero.form !== 'ben';
    for (let i = L.length - 1; i >= 0; i--) {
      const w = L[i], p = w.p; if (!w) continue; const dx = w.x - f.x, dz = w.z - f.z; w.d2 = dx * dx + dz * dz; if (w.bump > 0) w.bump -= dt; if (w.alarm && (w.alarm.t -= dt) <= 0 && !w.doll && !w.swim && w.state !== 'glued') this._react(w, w.alarm);
      if (w.slide && dt > 0 && !w.doll) this._slide(w, dt);
      if (dt > 0) switch (w.state) {
        case 'walk': case 'flee': this._walk(w, dt, N); this._ground(w, dt); break;
        case 'spot': w.act -= dt; w.t -= dt; if (!this._good(w.spot)) { w.alarm = { t: 0, x: w.x, z: w.z, k: .5, d: 0 }; break; } if (w.act < 0) this._idle(w); w.lookT -= dt; if (w.lookT < 0) { w.lookT = 1.6 + this.R() * 3.5; w.glance = w.has === 'phone' ? 0 : w.spot.kind === 'bus' && this.R() < .5 ? 1 : (this.R() - .5) * 1.3; } w.look = w.glance; if (w.t < 0 && w.spot.kind !== 'sit' && w.spot.kind !== 'vendor') { this._empty(w); this._rejoin(w); } this._pushed(w, N); break;
        case 'chat': this._chat(w, dt); this._pushed(w, N); break; case 'watch': this._watch(w, dt); this._pushed(w, N); break; case 'cower': w.t -= dt; if (w.t < 0) { w.state = 'flee'; w.fear = 3 + this.R() * 3; w.legs = false; this._rejoin(w, w.from); } this._pushed(w, N); break;
        case 'glued': w.t -= dt; if (w.t < 0) { w.state = 'walk'; w.hurry = 10; this._rejoin(w); } break; case 'doll': this._fallen(w, dt); break; case 'down': this._down(w, dt); break; case 'rise': this._rise(w); break; case 'swim': this._swim(w, dt); break;
      }
      if (!L.includes(w)) continue;
      // the hero in the street: some look, some wave or film, some would rather be elsewhere
      if (hero?.on) { const hx = hero.x - w.x, hz = hero.z - w.z, d = Math.hypot(hx, hz), a = wrap(Math.atan2(hx, hz) - w.yaw); if (d < (fly ? 11 : 2.6) && Math.abs(a) < 1.35 && (w.state === 'walk' || w.state === 'spot' || w.state === 'chat') && w.has !== 'text') { w.look = clamp(a, -1.15, 1.15); p.lookP += ((hero.y + (fly ? 1.5 : 1.2) > w.y + 2.4 ? -.35 : hero.form === 'greymatter' ? .45 : 0) - p.lookP) * Math.min(1, dt * 4); if (fly && d < 9 && w.met !== hero.form && w.state === 'walk' && !w.hold && w.path?.l.kind !== 'cross') { w.met = hero.form; const s = SCARY[hero.form] || 0; if (w.R < s * .8) w.alarm = { t: .15 + this.R() * .4, x: hero.x, z: hero.z, k: .62, d }; else if (hero.speed < 7 && this.R() < .5) { this._empty(w); w.state = 'watch'; w.t = 4 + this.R() * 5; w.from = hero; w.act = .1 + this.R() * .5; w.wave = this.R() < .45; w.legs = false; } } } else p.lookP *= 1 - Math.min(1, dt * 3); }
      if (w.state !== 'doll' && w.d2 < 14400 && kerbDist(w.x, w.z) < .1 && inCity(w.x, w.z)) this.road.push(w); w.r = .3;
      // seen or not, near or far
      const ex = w.x - cx, ez = w.z - cz, D = Math.sqrt(ex * ex + ez * ez + (w.y + 1 - cy) ** 2); _sp.center.set(w.x, w.y + .9, w.z + CITY_Z); _sp.radius = w.doll ? 2 : 1.5; const vis = D < 190 && _fr.intersectsSphere(_sp); w.unseen = vis ? Math.min(w.unseen, 3) : w.unseen + dt; const dist = Math.sqrt(w.d2);
      if (dist > GONE || (dist > 62 && w.unseen > 4) || w.unseen > 40 + w.R * 40 || (w.wet && w.unseen > (dist > 30 ? 2 : 14))) { this._drop(w); continue; }
      p.vis = vis; p.look += (clamp(w.look, -1.15, 1.15) - p.look) * Math.min(1, dt * 5); p.x = w.x; p.y = w.y; p.z = w.z; p.yaw = w.yaw; if (!w.doll) p.tick(dt); const k = !vis ? 3 : D < this.near * (p.lod === 0 ? 1.12 : 1) ? 0 : D < this.mid * (p.lod === 1 ? 1.08 : 1) ? 1 : 2, was = p.lod; if (k !== was || w.dirty) { if (w.dirty) p.lod = -1; this.people.setLod(p, k); w.dirty = false; } w.acc = (w.acc || 0) + dt; if (w.drip > 0 && !w.swim) { w.drip -= dt; if (vis && D < 25 && this.R() < dt * 5) this.fx?.drop?.(_p.set(w.x + (this.R() - .5) * .3, w.y + .2 + this.R() * .7, w.z + CITY_Z + (this.R() - .5) * .3)); } if (vis && D < 42 && w.state !== 'down' && !(w.swim && w.swim.ph < 3)) { const q = Math.min(1, (42 - D) / 12), sit = w.spot?.kind === 'sit'; Bl.add(w.x, w.doll ? this.map.heightAt(w.x, w.z + CITY_Z, w.doll.y) : w.y, w.z, sit ? .34 : w.doll ? .5 : .27, sit ? .42 : w.doll ? .5 : .27 + Math.min(.12, w.v * .06), w.yaw, (w.doll ? .4 * Math.max(0, 1 - (w.doll.y - w.y) * .4) : sit ? .42 : .55) * q); } if (!vis || w.doll) continue;
      const calm = w.state === 'spot' || w.state === 'chat', every = Math.max(1, (k === 0 ? 1 : k === 1 ? (D < 15 ? 1 : 2) : D < 45 ? 2 : 3) * this.every + (calm && k ? 1 : 0)); if (was === 3 || was === -1 || (this.frame + w.pf) % every === 0) { p.pose(w.acc); w.acc = 0; this.posed = true; }
    }
    for (const c of cast || []) Bl.add(c.x, c.y, c.z, c.w, c.l, c.yaw, c.k); Bl.end();
    if (this.posed || this.phys?.dolls.size) { this.people.flush(); this.posed = false; }
  }
  /** Standing or sitting people still give way to someone walking into them. */
  _pushed(w, N) { if (w.spot?.kind === 'sit') return; for (const o of N) { if (!o.push) continue; const ox = o.x - w.x, oz = o.z - w.z, d = Math.hypot(ox, oz) || .01, r = .27 + o.r; if (d < r) { w.x -= ox / d * (r - d); w.z -= oz / d * (r - d); this._bumped(w, o, ox / d, oz / d); } } }
}
