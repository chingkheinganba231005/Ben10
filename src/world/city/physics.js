// Everything in the city that can be shoved, knocked over, dented, burnt or blown up. Rapier (loaded a moment after the
// city) moves the bodies; only what is near the player exists in it, the rest just stands where it was placed.
// Inside: city coordinates (z without CITY_Z). The public methods take world coordinates.
import * as THREE from 'three';
import { BLOCKS, CITY_Z, CURB, QUAY_X, QUAY_Z, WEST_X, NORTH_Z, SW_Z, YARD_X, WATER_Y, inCity, kerbDist } from './plan.js';
import { SIZE } from './treekinds.js';

const NEAR = 46, FAR = 62, G = 13;
const STATIC = 1, LIGHT = 2, CAR = 4, PLAYER = 8, HEAVY = 16, PEOPLE = 32, grp = (m, f) => (m << 16) | f;
const ANY = STATIC | LIGHT | CAR | HEAVY | PEOPLE, GR = { doll: grp(PEOPLE, STATIC | LIGHT | CAR | HEAVY | PLAYER), static: grp(STATIC, 0xffff), light: grp(LIGHT, ANY | PLAYER), heavy: grp(HEAVY, ANY), car: grp(CAR, ANY), player: grp(PLAYER, LIGHT | PEOPLE) };
/** Bolted to the ground: the blow (N·s) it takes to tear them loose. */
const BOLTED = { lamp: 2500, lampPark: 1400, signal: 4600, flag: 3400, hoop: 4200, hydrant: 1700, mailbox: 850, meter: 330, bollard: 1700, sign: 210, stop: 260, fence: 300, fenceIron: 800, fenceWood: 420, rack: 380, cabinet: 1800, pump: 2100, planterBox: 1200 };
/** Parts that stick out, so a fallen lamp or signal rests on its arm: [x, y, z, hx, hy, hz]. */
const ARMS = { signal: [0, 5.3, 2.6, .12, .3, 2.5], lamp: [0, 6.7, .95, .1, .14, .95], parasol: [0, 2.25, 0, .95, .12, .95], hoop: [0, 3.45, .9, .9, .52, .06], stop: [0, 2.3, .04, .38, .38, .03], sign: [0, 2.15, .04, .22, .3, .03], flag: null };
/** Weight behind a form's shoulder, kg: running into things. */
export const WEIGHT = { ben: 42, heatblast: 95, wildmutt: 320, diamondhead: 480, xlr8: 90, greymatter: 1, fourarms: 640, stinkfly: 130 };
/** What each form moves aside just by walking, kg. */
const SHOVE = { ben: 16, heatblast: 30, wildmutt: 75, diamondhead: 130, xlr8: 20, greymatter: 0.5, fourarms: 280, stinkfly: 16 };

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), UP = new THREE.Vector3(0, 1, 0);
const x0 = (p) => p._px ?? 0, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), none = () => {};

export class CityPhysics {
  constructor(map, collision) {
    this.map = map; this.col = collision; this.act = new Set(); this.cars = new Set(); this.loose = new Set(); this.trees = []; this.acc = 0; this.shove = 16; this.form = 'ben'; this.obstacles = []; this.jets = []; this.later = []; this.t = 0; this.capOff = true; this.hitAt = new WeakMap(); this.people = null; this.dolls = new Set(); this.dollGroup = GR.doll;
    this.fx = { hit: none, break: none, explode: none, burn: none, smoke: none, wall: none, jet: none, splash: none, sparks: none, crash: none };
  }
  async load() {
    const mod = await import('@dimforge/rapier3d-compat'), R = this.R = mod.default ?? mod; await R.init();
    const W = this.world = new R.World({ x: 0, y: -G, z: 0 }); W.timestep = 1 / 60; this.ev = new R.EventQueue(true); this.byCol = new Map(); this._static();
    this.capB = W.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0)); this._cap('ben'); return this;
  }
  _cap(form) { // the player as a solid that light things give way to
    if (this.capC) this.world.removeCollider(this.capC, false); const tall = { ben: 1.35, greymatter: .25, fourarms: 2.6, diamondhead: 2.1, wildmutt: 1.1, stinkfly: 1.0 }[form] || 1.7, r = { greymatter: .08, fourarms: .58, wildmutt: .5, diamondhead: .42, stinkfly: .42 }[form] || .27;
    this.capH = tall; this.capC = this.world.createCollider(this.R.ColliderDesc.capsule(Math.max(.02, tall / 2 - r), r).setTranslation(0, tall / 2, 0).setFriction(.2).setCollisionGroups(GR.player).setEnabled(!this.capOff), this.capB);
  }
  setForm(form) { if (form === this.form) return; this.form = form; this.shove = SHOVE[form] ?? 16; this._cap(form); for (const o of this.act) for (const c of o.rc) c.setCollisionGroups(this._light(o) ? GR.light : GR.heavy); }
  _light(o) { return !o.bolted && o.D.kg <= this.shove; }

  // ------------------------------------------------------------ the parts that never move
  _static() {
    const { R, world: W } = this, B = this.ground = W.createRigidBody(R.RigidBodyDesc.fixed()), F = .85, box = (x0, z0, x1, z1, top, h = 1) => { if (x1 > x0 && z1 > z0) W.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, h / 2, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, top - h / 2, (z0 + z1) / 2).setFriction(F).setCollisionGroups(GR.static), B); };
    box(WEST_X, SW_Z, QUAY_X, NORTH_Z, 0, 2); box(YARD_X, QUAY_Z, QUAY_X, SW_Z, 0, 2);
    for (const b of BLOCKS) box(b.x0, b.z0, b.x1, b.z1, CURB);
    box(WEST_X, SW_Z, -309.5, 23, CURB); box(WEST_X, 33, -309.5, NORTH_Z, CURB); box(-309.5, 255.5, QUAY_X, NORTH_Z, CURB); box(-309.5, SW_Z, -210.5, -363.5, CURB); box(YARD_X, SW_Z, -210.5, -454.5, CURB); box(211, QUAY_Z, QUAY_X, -69.2, CURB); box(211, -54.8, QUAY_X, NORTH_Z, CURB); box(YARD_X, QUAY_Z, 211, -454.5, CURB);
    for (const f of this.map.buildings.footprints) W.createCollider(R.ColliderDesc.cuboid(f.hx, f.h / 2, f.hz).setTranslation(f.cx, f.h / 2 + CURB, f.cz).setFriction(.6).setCollisionGroups(GR.static), B);
    for (const c of this.map.marks.colliders) { if (c.step) continue; const top = c.top ?? 6, b = c.base ?? 0, h = Math.max(.05, (top - b) / 2), d = c.r !== undefined ? R.ColliderDesc.cylinder(h, c.r) : R.ColliderDesc.cuboid(c.hx, h, c.hz).setRotation(_q.setFromAxisAngle(UP, Math.atan2(-c.uz, c.ux))); W.createCollider(d.setTranslation(c.x, b + h, c.z - CITY_Z).setFriction(.6).setCollisionGroups(GR.static), B); }
  }
  /** Hills, park and beach: a patch of real ground that follows the player around outside the streets. */
  _land(x, z) {
    const m = 58, out = x < WEST_X + m || x > QUAY_X - m || z > NORTH_Z - m || z < SW_Z + m; if (!out) return;
    if (this.landAt && Math.hypot(x - this.landAt[0], z - this.landAt[1]) < 26) return; const n = 44, S = 3.2, X = Math.round(x / S) * S, Z = Math.round(z / S) * S, H = new Float32Array((n + 1) * (n + 1)); this.landAt = [X, Z];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const px = X + (j - n / 2) * S, pz = Z + (i - n / 2) * S; H[j * (n + 1) + i] = inCity(px, pz) ? -.6 : this.map.heightAt(px, pz + CITY_Z, 60); }
    if (this.landB) this.world.removeRigidBody(this.landB); this.landB = this.world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(X, 0, Z)); this.world.createCollider(this.R.ColliderDesc.heightfield(n, n, H, { x: n * S, y: 1, z: n * S }).setFriction(.95).setCollisionGroups(GR.static), this.landB);
  }

  // ------------------------------------------------------------ what is near the player
  _near(x, z) {
    if (this._nx !== undefined && Math.hypot(x - this._nx, z - this._nz) < 4) return; this._nx = x; this._nz = z; const P = this.map.props;
    for (let i = Math.floor((x - NEAR) / 32); i <= Math.floor((x + NEAR) / 32); i++) for (let j = Math.floor((z - NEAR) / 32); j <= Math.floor((z + NEAR) / 32); j++) for (const o of P.cells.get((i + 400) * 4096 + j + 400) || []) if (!o.body && !o.gone && !o.D.flat && Math.hypot((o.px ?? o.x) - x, (o.pz ?? o.z) - z) < NEAR) this._addProp(o);
    for (const o of this.loose) if (!o.body && !o.gone && Math.hypot(o.px - x, o.pz - z) < NEAR) this._addProp(o);
    for (const o of [...this.act]) if (Math.hypot((o.px ?? o.x) - x, (o.pz ?? o.z) - z) > FAR) this._dropProp(o);
    for (const t of this._treeSet || []) if (Math.hypot(t.x - x, t.z - z) > FAR && t.rb) { this.world.removeRigidBody(t.rb); t.rb = null; this._treeSet.delete(t); }
    this._treeSet ||= new Set(); const T = this.map.trees; for (let i = Math.floor((x - NEAR) / 40); i <= Math.floor((x + NEAR) / 40); i++) for (let j = Math.floor((z - NEAR) / 40); j <= Math.floor((z + NEAR) / 40); j++) for (const t of T.cells.get((i + 500) * 2048 + j + 500) || []) if (t.col && !t.gone && !t.rb && Math.hypot(t.x - x, t.z - z) < NEAR) { t.rb = this.world.createRigidBody(this.R.RigidBodyDesc.fixed().setTranslation(t.x, t.y + 1.8, t.z)); const c = this.world.createCollider(this.R.ColliderDesc.cylinder(1.8, Math.max(.1, t.col.r)).setFriction(.7).setCollisionGroups(GR.static), t.rb); this.byCol.set(c.handle, { kind: 'tree', o: t }); this._treeSet.add(t); }
    // far from here and out of sight for a while: the city tidies up
    for (const o of [...this.loose]) { if (o.body) continue; const d = Math.hypot(o.px - x, o.pz - z); if (d > 170) this.restore(o); }
    for (const c of [...this.cars]) if (c.state === 'loose' && Math.hypot(c.x - x, c.z - z) > 190) { this._dropCar(c); if (c._spot) c._spot.off = false; this.map.fleet.remove(c); }
  }
  _addProp(o) {
    const { R, world: W } = this, D = o.D, s = o.s, h = D.h * s; o.bolted = (D.fix || BOLTED[o.type] !== undefined) && !o.broken;
    // stands like a rock until something comes near
    o.dyn = !!(o.loose || o.broken) && !o.bolted; const d = o.dyn ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.fixed(), P = o.pose; if (P) d.setTranslation(P[0], P[1], P[2]).setRotation({ x: P[3], y: P[4], z: P[5], w: P[6] }); else d.setTranslation(o.x, o.y, o.z).setRotation(_q.setFromEuler(_e.set(o.lean, o.rot, 0)));
    const b = o.body = W.createRigidBody(d.setSleeping(true).setAngularDamping(.35).setLinearDamping(.05)), g = this._light(o) ? GR.light : GR.heavy, flat = Array.isArray(D.r); o.rc = [];
    const put = (cd, kg) => { const c = W.createCollider(cd.setFriction(.62).setRestitution(.12).setMass(kg).setCollisionGroups(g).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(Math.max(40, D.kg * 55)), b); this.byCol.set(c.handle, { kind: 'prop', o }); o.rc.push(c); };
    const kg = Math.max(1, D.kg); if (D.solid) for (const [x, z, hx, hz] of D.solid) put(R.ColliderDesc.cuboid(hx * s, h / 2, hz * s).setTranslation(x * s, h / 2, z * s), kg / D.solid.length); else if (D.shape === 'cone') { put(R.ColliderDesc.cone(h / 2, D.r * s * .82).setTranslation(0, h / 2, 0), kg * .5); put(R.ColliderDesc.cuboid(D.r * s, .02, D.r * s).setTranslation(0, .02, 0), kg * .5); } else if (flat) put(R.ColliderDesc.cuboid(D.r[0] * s, h / 2, D.r[1] * s).setTranslation(0, h / 2, 0), kg); else put(R.ColliderDesc.cylinder(h / 2, Math.max(.06, D.r * s)).setTranslation(0, h / 2, 0), kg);
    const A = ARMS[o.type]; if (A) put(R.ColliderDesc.cuboid(A[3] * s, A[4] * s, A[5] * s).setTranslation(A[0] * s, A[1] * s, A[2] * s), kg * .12); this.act.add(o);
  }
  /** Something is about to touch it: from now on it can move. */
  _wake(o) { if (o.dyn || o.bolted || !o.body || o.D.fix) return; o.dyn = true; o.dynT = this.t; o.body.setBodyType(this.R.RigidBodyType.Dynamic, true); }
  _rest(o) { o.dyn = false; const b = o.body; b.setBodyType(this.R.RigidBodyType.Fixed, false); b.setTranslation({ x: o.x, y: o.y, z: o.z }, false); b.setRotation(_q.setFromEuler(_e.set(o.lean, o.rot, 0)), false); this.map.props.place(o); }
  _dropProp(o) { if (o.loose) this._save(o); for (const c of o.rc) this.byCol.delete(c.handle); this.world.removeRigidBody(o.body); o.body = null; o.rc = null; this.act.delete(o); }
  _save(o) { const p = o.body.translation(), q = o.body.rotation(); o.pose = [p.x, p.y, p.z, q.x, q.y, q.z, q.w]; o.px = p.x; o.pz = p.z; }
  /** Put a prop back the way the city was built. */
  restore(o) { if (o.body) this._dropProp(o); o.pose = null; o.broken = o.loose = o.gone = false; o.px = o.pz = undefined; this.map.props.place(o); for (const c of o.cols) if (!this.col.list.includes(c)) this.col.add(c); this.loose.delete(o); }
  /** From standing in its place to lying about: the old outline no longer blocks anyone. */
  _loosen(o) { if (o.loose) return; o.loose = true; for (const c of o.cols) this.col.remove(c); this.loose.add(o); }
  _tear(o) { // bolts give way
    o.broken = true; const p = [o.x, o.y, o.z]; this._dropProp(o); this._addProp(o); this._loosen(o); this.fx.break(this._W(o.x, o.y + .15, o.z), o.type, o.D.snd);
    if (o.type === 'hydrant') { this.jets.push({ x: p[0], y: p[1], z: p[2], t: 26 }); this.fx.jet(this._W(...p), 1, true); } if (o.type === 'lamp' || o.type === 'signal' || o.type === 'lampPark') this.fx.sparks(this._W(o.x, o.y + .5, o.z), 26); if (o.type === 'pump') { this.fx.explode(this._W(o.x, .6, o.z), 1.5); this.later.push({ t: .02, f: () => this.blast(this._W(o.x, .5, o.z), 8, 11000, { heat: 1, up: .7 }) }); }
  }
  _W(x, y, z) { return new THREE.Vector3(x, y, z + CITY_Z); }

  // ------------------------------------------------------------ cars
  _syncCars(x, z) {
    for (const c of this.map.fleet.cars) {
      const n = c.on && (c.x - x) ** 2 + (c.z - z) ** 2 < (c.rb ? FAR * FAR : NEAR * NEAR); if (c.rb && (!n || c.rbT !== c.T) && c.state !== 'loose') this._dropCar(c); if (!n || c.state === 'loose') { if (c.on && c.state === 'loose' && !c.rb && n) this._addCar(c); continue; }
      if (!c.rb) this._addCar(c); else if (c.v || c.moved) { _q.setFromEuler(_e.set(c.pitch, c.yaw, c.roll)); c.rb.setNextKinematicTranslation({ x: c.x, y: c.y, z: c.z }); c.rb.setNextKinematicRotation(_q); }
    }
  }
  _addCar(c) {
    const { R, world: W } = this, T = c.T, loose = c.state === 'loose'; _q.copy(c.quat || _q2.setFromEuler(_e.set(c.pitch, c.yaw, c.roll)));
    const b = c.rb = W.createRigidBody((loose ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.kinematicPositionBased()).setTranslation(c.x, c.y, c.z).setRotation(_q).setAngularDamping(.6).setLinearDamping(.08)); c.rbT = T; c.rcs = [];
    const tall = c.type === 'bus' || c.type === 'van', put = (hx, y0, y1, hz, dz, kg) => { const q = W.createCollider(R.ColliderDesc.roundCuboid(hx - .12, (y1 - y0) / 2 - .12, hz - .12, .12).setTranslation(0, (y0 + y1) / 2, dz).setMass(kg).setFriction(.55).setRestitution(.08).setCollisionGroups(GR.car).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(T.kg * 45), b); this.byCol.set(q.handle, { kind: 'car', o: c }); c.rcs.push(q); };
    if (tall) { put(T.hx * .97, .02, T.h * .55, T.hz * .98, 0, T.kg * .82); put(T.hx * .95, T.h * .5, T.h * .99, T.hz * .97, 0, T.kg * .18); } else { put(T.hx * .97, .02, T.h * .62, T.hz * .98, 0, T.kg * .88); put(T.hx * .8, T.h * .56, T.h * .98, T.hz * .42, -T.hz * .1, T.kg * .12); }
    if (loose) b.sleep(); this.cars.add(c);
  }
  _dropCar(c) { if (!c.rb) return; for (const q of c.rcs) this.byCol.delete(q.handle); this.world.removeRigidBody(c.rb); c.rb = null; this.cars.delete(c); }
  /** Out of the traffic (or its parking space) and into the hands of physics. */
  freeCar(c) {
    if (c.state === 'loose') return; const v = c.v || 0; c._spot = c.spot; this.map.traffic.release(c); if (!c.rb) this._addCar(c); const b = c.rb, y = c.yaw; b.setBodyType(this.R.RigidBodyType.Dynamic, true); b.setLinvel({ x: Math.sin(y) * v, y: 0, z: Math.cos(y) * v }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); c.quat = new THREE.Quaternion().setFromEuler(_e.set(c.pitch, c.yaw, c.roll)); c.v = 0; c.air = 0; c.ground = c.y; c.yawQ = c.yaw; c.moved = true;
  }
  /** A blow to a car: J = impulse (N·s), at = where (city coordinates). */
  hitCar(c, J, at, { dmg = 0, heat = 0, dent = true, spin = .5 } = {}) {
    this.freeCar(c); const b = c.rb, com = b.worldCom(), p = { x: com.x + (at.x - com.x) * spin, y: com.y + clamp(at.y - com.y, -.5, .4) * spin, z: com.z + (at.z - com.z) * spin }; b.applyImpulseAtPoint(J, p, true);
    if (dent) this._dent(c, at, clamp(Math.hypot(J.x, J.y, J.z) / c.T.kg * .05, .06, .42)); this.damage(c, dmg, heat);
  }
  _dent(c, at, depth) { _q.copy(c.quat || _q2.setFromEuler(_e.set(c.pitch, c.yaw, c.roll))).invert(); _v.set(at.x - c.x, at.y - c.y, at.z - c.z).applyQuaternion(_q); const T = c.T; this.map.fleet.dent(c, clamp(_v.x, -T.hx, T.hx), clamp(_v.y, .25, T.h), clamp(_v.z, -T.hz, T.hz), .75 + depth * 1.4, depth); }
  damage(c, dmg, heat = 0) { if (c.dead) return; c.hp -= dmg; if (c.hp < c.T.hp * .62) c.smoking = true; if (heat) { c.burn = Math.min(.3, c.burn + .1); if (c.hp < c.T.hp * .75) this.ignite(c, 4.6); } if (c.hp <= 0) this.ignite(c, heat ? .05 : 2.2); }
  ignite(c, t) { if (c.dead) return; c.fuse = Math.min(c.fuse ?? 99, t); if (c.state === 'drive') this.freeCar(c); }
  explode(c) {
    if (c.dead) return; c.dead = true; c.fuse = undefined; c.hp = 0; c.siren = c.head = 0; this.freeCar(c); const T = c.T, b = c.rb, at = this._W(c.x, c.y + T.h * .5, c.z), k = clamp(1500 / T.kg, .3, 1.1); c.glow = 1; c.wheelsOff = (1 << Math.floor(Math.random() * 4)) | (Math.random() < .6 ? 1 << Math.floor(Math.random() * 4) : 0); c.lod = '?';
    b.applyImpulse({ x: (Math.random() - .5) * T.kg * 1.6, y: T.kg * 6.2 * k, z: (Math.random() - .5) * T.kg * 1.6 }, true); b.applyTorqueImpulse({ x: (Math.random() - .5) * T.kg * 3.4 * k, y: (Math.random() - .5) * T.kg * 1.2, z: (Math.random() - .5) * T.kg * 3.4 * k }, true);
    for (let i = 0; i < 3; i++) this._dent(c, { x: c.x + (Math.random() - .5) * 2, y: c.y + .8 + Math.random() * .6, z: c.z + (Math.random() - .5) * 3 }, .25 + Math.random() * .2); c.smokeT = 45; this.fx.explode(at, T.kg > 5000 ? 2.4 : 1.7); this.later.push({ t: .06, f: () => this.blast(at, 8.5, 11500, { heat: 1, up: .55, except: c }) });
  }

  // ------------------------------------------------------------ blows
  /** Push one prop: dir (unit), J (N·s), at (city coordinates, optional). Returns true if it moved. */
  push(o, dir, J, { at, vcap = o.D.kg > 250 ? 11 : 15, spin = .35 } = {}) {
    if (!o.body) return false; if (o.bolted) { if (o.D.fix || J < BOLTED[o.type]) return false; this._tear(o); J *= .75; } const b = o.body, kg = Math.max(1, o.D.kg), dv = Math.min(vcap, J / (kg + 45)); if (dv < .15 || o.D.fix) return false; this._wake(o); this._loosen(o);
    const c = b.worldCom(), h = o.D.h * o.s, y = at ? clamp(at.y - c.y, -h * .5, h * .5) : h * .18; b.applyImpulseAtPoint({ x: dir.x * dv * kg, y: dir.y * dv * kg, z: dir.z * dv * kg }, { x: c.x + (Math.random() - .5) * .08, y: c.y + y * spin, z: c.z + (Math.random() - .5) * .08 }, true); return true;
  }
  _hurt(o, dir, power) { if (power / (o.D.kg + 45) > 9 && SMASH[o.type] && (o.D.fix || Math.random() < .8)) { this.smash(o, dir); return true; } return false; }
  /** Light wooden and paper things burst instead of flying off whole. */
  smash(o, dir) { this._loosen(o); if (o.body) { this._save(o); this._dropProp(o); } o.gone = true; this.map.props.mesh.setVisibleAt(o.id, false); this.map.props._seen?.delete(o); this.fx.break(this._W(o.px ?? o.x, o.y + .3, o.pz ?? o.z), o.type, SMASH[o.type], dir); }

  /** An explosion or a slam: everything around is thrown outwards. opts: up, heat, except, by, dir. */
  blast(pos, radius, power, { up = .45, heat = 0, except = null, by = '', dir = null } = {}) {
    const x = pos.x, y = pos.y, z = pos.z - CITY_Z; let n = 0; this.map.lawn?.wave(x, z, clamp(power / 7000, .15, 1.4));
    for (const o of [...this.act]) { const p = o.body.worldCom(), dx = p.x - x, dz = p.z - z, dy = p.y - y, r = Array.isArray(o.D.r) ? Math.min(...o.D.r) : o.D.r, d = Math.max(0, Math.hypot(dx, dz) - r * o.s); if (d > radius || Math.abs(dy) > radius + o.D.h * .5) continue; const k = 1 - d / radius * .8, l = Math.hypot(dx, dz) || 1; _w.set(dx / l, up, dz / l); if (dir) _w.addScaledVector(dir, 1.4); _w.normalize(); if (this._hurt(o, _w, power * k)) { n++; continue; } if (this.push(o, _w, power * k, { spin: .8 })) n++; }
    for (const c of [...this.cars]) { if (c === except || !c.on) continue; const P = this._onCar(c, x, y, z); if (P.d > radius) continue; const k = 1 - P.d / radius * .8, l = Math.hypot(c.x - x, c.z - z) || 1, J = power * k; if (J / c.T.kg < (heat ? .12 : .45)) continue; const jv = Math.min(J, c.T.kg * 9) * (c.dead ? .4 : heat ? 1.1 : 1); /* a wreck has nothing left to blow up */ _w.set((c.x - x) / l, up * .8, (c.z - z) / l).normalize(); if (heat && J / c.T.kg < 1.2 && c.state !== 'loose' && c.type === 'bus') { this.damage(c, 30 * k, heat); continue; } this.hitCar(c, { x: _w.x * jv, y: _w.y * jv, z: _w.z * jv }, P, { dmg: heat ? 26 + 34 * k * Math.min(2, power / 3000) : J / c.T.kg * 9, heat, dent: J / c.T.kg > .8 }); n++; }
    for (const t of [...this._treeSet || []]) if (Math.hypot(t.x - x, t.z - z) < radius * .7 && power > 9000) { _w.set(t.x - x, 0, t.z - z).normalize(); if (this.fell(t, _w, power * .5)) n++; }
    this.people?.blast(pos, radius, power, { heat, up }); return n;
  }
  /** Nearest point of a car's body to a point: { x, y, z, d }. */
  _onCar(c, x, y, z) { const q = _q.copy(c.quat || _q2.setFromEuler(_e.set(0, c.yaw, 0))), T = c.T; _v.set(x - c.x, y - c.y, z - c.z).applyQuaternion(_q2.copy(q).invert()); _v.set(clamp(_v.x, -T.hx, T.hx), clamp(_v.y, .2, T.h * .9), clamp(_v.z, -T.hz, T.hz)).applyQuaternion(q); const P = { x: c.x + _v.x, y: c.y + _v.y, z: c.z + _v.z }; P.d = Math.hypot(P.x - x, P.z - z, Math.max(0, Math.abs(P.y - y) - 1)); return P; }
  /** A punch or a tackle from pos along dir. Returns { point, kind, o } of the nearest thing it landed on, or null. */
  strike(pos, dir, reach, power, { up = .25, by = '', width = .75, heat = 0 } = {}) {
    const x = pos.x, y = pos.y, z = pos.z - CITY_Z, hits = [], see = (kind, o, px, py, pz, r) => { const dx = px - x, dz = pz - z, a = dx * dir.x + dz * dir.z, l = Math.abs(dx * dir.z - dz * dir.x); if (a < -.35 || a > reach + r || l > width + r) return; hits.push({ kind, o, d: Math.max(0, a - r), p: { x: px, y: py, z: pz } }); };
    for (const o of this.act) { const p = o.body.worldCom(), h = o.D.h * o.s; if (Math.abs(p.y - y - 1) > h / 2 + 1.6) continue; const r = o.loose ? Math.max(.3, h * .3) : Array.isArray(o.D.r) ? Math.max(...o.D.r) * o.s : o.D.r * o.s; see('prop', o, p.x, clamp(y + 1.1, p.y - h / 2, p.y + h / 2), p.z, r); }
    for (const c of this.cars) { const P = this._onCar(c, x + dir.x * .6, y + 1, z + dir.z * .6), dx = P.x - x, dz = P.z - z, a = dx * dir.x + dz * dir.z; if (P.d < reach - .3 && a > -.4) hits.push({ kind: 'car', o: c, d: P.d, p: P }); }
    for (const t of this._treeSet || []) see('tree', t, t.x, y + 1.2, t.z, t.col.r);
    const who = this.people?.strike(pos, dir, reach, power, { up, by, width }); if (!hits.length) return who; hits.sort((a, b) => a.d - b.d); let big = 0;
    for (const h of hits) { _w.set(dir.x, up, dir.z).normalize(); if (h.kind === 'prop') { if (!this._hurt(h.o, _w, power)) { const moved = this.push(h.o, _w, power, { at: h.p, spin: .7 }); if (!moved && !big) big++; } } else { if (big++) continue; if (h.kind === 'car') { const J = Math.min(power, h.o.T.kg * 13); if (J / h.o.T.kg > .3) this.hitCar(h.o, { x: _w.x * J, y: _w.y * J, z: _w.z * J }, h.p, { dmg: J / h.o.T.kg * 7, heat }); } else this.fell(h.o, _w, power); } this.fx.hit(this._W(h.p.x, h.p.y, h.p.z), h.kind === 'car' ? 'car' : h.kind === 'tree' ? 'wood' : h.o.D.snd, clamp(power / 9000, .12, 1)); }
    const f = hits[0]; return { point: this._W(f.p.x, f.p.y, f.p.z), kind: f.kind, o: f.o };
  }
  /** The nearest building wall within r of a point: { point, normal } (world), or null. */
  face(pos, r) {
    const x = pos.x, y = pos.y, z = pos.z - CITY_Z; let best = null; for (const f of this.map.buildings.footprints) { const dx = Math.abs(x - f.cx) - f.hx, dz = Math.abs(z - f.cz) - f.hz; if (dx > r || dz > r || y > f.h + .5) continue; const d = Math.hypot(Math.max(0, dx), Math.max(0, dz)); if (best && d >= best.d) continue; const sx = Math.sign(x - f.cx) || 1, sz = Math.sign(z - f.cz) || 1; best = dx > dz ? { d, point: this._W(f.cx + sx * f.hx, y, clamp(z, f.cz - f.hz, f.cz + f.hz)), normal: new THREE.Vector3(sx, 0, 0) } : { d, point: this._W(clamp(x, f.cx - f.hx, f.cx + f.hx), y, f.cz + sz * f.hz), normal: new THREE.Vector3(0, 0, sz) }; }
    return best;
  }
  /** A gust of wind: light things tumble away. */
  gust(pos, dir, range, power) { const x = pos.x, z = pos.z - CITY_Z; this.map.lawn?.wave(x, z, .9); for (const o of [...this.act]) { const p = o.body.worldCom(), dx = p.x - x, dz = p.z - z, a = dx * dir.x + dz * dir.z, l = Math.abs(dx * dir.z - dz * dir.x); if (a < 0 || a > range || l > .8 + a * .5) continue; _w.set(dir.x, .35, dir.z).normalize(); this.push(o, _w, power * (1 - a / range * .7), { vcap: 9, spin: .9 }); } this.people?.gust(pos, dir, range, power); }
  /** Slime: cars it lands on are stuck for a while. */
  goo(pos, r) { const x = pos.x, z = pos.z - CITY_Z; for (const c of this.map.fleet.cars) { if (!c.on || Math.abs(c.x - x) > 9 || Math.abs(c.z - z) > 9) continue; const P = this._onCar(c, x, pos.y, z); if (P.d < r) c.stuck = 8; } this.people?.goo(pos, r); }
  /** Tiny fingers in the wiring: the nearest machine dies in a shower of sparks. */
  short(pos, r) {
    const x = pos.x, z = pos.z - CITY_Z; let best = null; const see = (d, h) => { if (d < r && (!best || d < best.d)) best = { d, ...h }; };
    for (const c of this.cars) { const P = this._onCar(c, x, pos.y, z); see(P.d, { c, point: this._W(P.x, P.y + .3, P.z) }); } for (const o of this.act) if (/signal|lamp|cabinet|pump|ac|meter/.test(o.type)) see(Math.hypot(o.x - x, o.z - z), { o, point: this._W(o.x, o.y + 1, o.z) });
    if (!best) return null; this.fx.sparks(best.point, 40); if (best.c) { best.c.stuck = 10; best.c.head = 1; this.fx.alarm?.(best.point); } else if (best.o.type === 'signal') this.map.traffic.dark?.(best.o); else if (/^lamp/.test(best.o.type)) { best.o.dark = true; (this.darkened ||= []).push(best.o); } return best;
  }
  /** A street tree gives way: it topples over, crown and all. */
  fell(t, dir, power) {
    if (t.gone || t.col.r > .3 || power < 5200) return false; const { R, world: W } = this, T = this.map.trees, P = T.pools[t.k]; if (!P) return false; if (this.trees.length > 4) this._dropTree(this.trees.shift());
    if (t.rb) { W.removeRigidBody(t.rb); t.rb = null; this._treeSet.delete(t); } T.remove(t); this.col.remove(t.col); const H = SIZE[t.k] * t.s, r = t.col.r, b = W.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(t.x, t.y, t.z).setRotation(_q.setFromAxisAngle(UP, t.rot)).setAngularDamping(.9).setLinearDamping(.25));
    W.createCollider(R.ColliderDesc.cylinder(H * .3, r).setTranslation(0, H * .3, 0).setMass(260).setFriction(.8).setCollisionGroups(GR.heavy), b); W.createCollider(R.ColliderDesc.ball(H * .2).setTranslation(0, H * .66, 0).setMass(90).setFriction(.95).setRestitution(0).setCollisionGroups(GR.heavy), b);
    const ms = P.ms.map((m) => { const n = new THREE.InstancedMesh(m.geometry, m.material, 1); n.castShadow = n.receiveShadow = true; n.frustumCulled = false; T.group.add(n); return n; }), f = { t, b, ms, r, H, life: 0 }; this.trees.push(f); _w.copy(dir).setY(0).normalize(); const dv = clamp(power / 4200, 1.4, 3.6); b.applyImpulseAtPoint({ x: _w.x * 350 * dv, y: 60, z: _w.z * 350 * dv }, { x: t.x, y: t.y + H * .45, z: t.z }, true);
    this.fx.break(this._W(t.x, t.y + .5, t.z), 'tree', 'wood'); this._treeSync(f); return true;
  }
  _treeSync(f) { const p = f.b.translation(), q = f.b.rotation(); _m.compose(_v.set(p.x, p.y - .05, p.z), _q.set(q.x, q.y, q.z, q.w), _s.setScalar(f.t.s)); for (const m of f.ms) { m.setMatrixAt(0, _m); m.instanceMatrix.needsUpdate = true; } f.x = p.x; f.z = p.z; }
  _dropTree(f) { this.world.removeRigidBody(f.b); for (const m of f.ms) { m.removeFromParent(); m.dispose(); } }

  // ------------------------------------------------------------ every frame
  /** player: { pos (world), vel, speed, form, on: true while he is really there and in play }. */
  update(dt, player) {
    if (!this.world) return; this.t += dt; const x = player.pos.x, z = player.pos.z - CITY_Z; this.setForm(player.form); this._near(x, z); this._land(x, z); this._syncCars(x, z);
    for (let i = this.later.length - 1; i >= 0; i--) { const e = this.later[i]; if ((e.t -= dt) <= 0) { this.later.splice(i, 1); e.f(); } }
    // the player's own solid: put away while they are flying past or not in play (never moved there in one step: that would count as speed)
    const hide = player.speed > 9 || !player.on; if (hide) { if (!this.capOff) { this.capC.setEnabled(false); this.capOff = true; } } else { const at = { x, y: player.pos.y + .02, z }; if (this.capOff || Math.hypot(x - this._px, z - this._pz) > 1) { this.capB.setTranslation(at, false); this.capB.setNextKinematicTranslation(at); if (this.capOff) { this.capC.setEnabled(true); this.capOff = false; } } else this.capB.setNextKinematicTranslation(at); } this._px = x; this._pz = z;
    if (player.on) { for (const o of this.act) if (!o.dyn && !o.bolted && o.D.kg <= this.shove && Math.abs((o.px ?? o.x) - x) < 2.2 && Math.abs((o.pz ?? o.z) - z) < 2.2) this._wake(o); if (player.speed > 2.6) this._bump(player, x, z); }
    this.acc = Math.min(this.acc + dt, .05); let n = 0; while (this.acc >= 1 / 60 && n++ < 3) { this.acc -= 1 / 60; for (const d of this.dolls) d.step(); this.world.step(this.ev); this._events(); } if (n) this._sync();
    this._carLife(dt); for (let i = this.jets.length - 1; i >= 0; i--) { const j = this.jets[i]; j.t -= dt; this.fx.jet(this._W(j.x, j.y, j.z), Math.min(1, j.t / 4)); if (j.t <= 0) this.jets.splice(i, 1); }
  }
  /** Running into things. */
  _bump(P, x, z) {
    const v = P.vel, sp = Math.hypot(v.x, v.z); if (sp < 2.6) return; const ux = v.x / sp, uz = v.z / sp, kg = WEIGHT[P.form] || 42, J = kg * sp, r = P.r + .22, y = P.pos.y, now = this.t; _w.set(ux, sp > 9 ? .3 : .12, uz).normalize();
    for (const o of [...this.act]) { if (o.loose && o.D.kg <= this.shove && sp < 9) continue; const p = o.body.worldCom(), dx = p.x - x, dz = p.z - z, R = r + (Array.isArray(o.D.r) ? Math.max(...o.D.r) : o.D.r) * o.s; if (dx * dx + dz * dz > R * R || dx * ux + dz * uz < 0 || Math.abs(p.y - y - this.capH / 2) > o.D.h * o.s / 2 + this.capH / 2) continue; if (Array.isArray(o.D.r) && !this._touch(o, x, z, r)) continue; if (now - (this.hitAt.get(o) ?? -9) < .3) continue; this.hitAt.set(o, now); const d = _s.set(ux * .8 + dx / (Math.hypot(dx, dz) || 1) * .5, _w.y, uz * .8 + dz / (Math.hypot(dx, dz) || 1) * .5).normalize(); if (this.push(o, d, J, { vcap: Math.min(13, sp * 1.15), spin: 1 })) { this.fx.hit(this._W(p.x, p.y, p.z), o.D.snd, clamp(J / 2500, .15, .8)); P.onHit?.(o, J); } }
    if (J > 500 && sp > 4) for (const c of [...this.cars]) { const Q = this._onCar(c, x, y + .8, z); if (Q.d > r + .1 || (Q.x - x) * ux + (Q.z - z) * uz < 0 || now - (this.hitAt.get(c) ?? -9) < .5) continue; this.hitAt.set(c, now); const k = J / c.T.kg; if (k < .55) continue; const j = J * 1.5; this.hitCar(c, { x: ux * j, y: j * .1, z: uz * j }, Q, { dmg: k * 6 }); this.fx.hit(this._W(Q.x, Q.y, Q.z), 'car', clamp(k / 4, .2, 1)); P.onHit?.(c, J); }
    if (J > 2400) for (const t of [...this._treeSet]) if (Math.hypot(t.x - x, t.z - z) < r + t.col.r + .15 && (t.x - x) * ux + (t.z - z) * uz > 0) { if (this.fell(t, _w, J * 2.2)) P.onHit?.(t, J); }
  }
  _touch(o, x, z, r) { const q = o.body.rotation(), p = o.body.translation(); _v.set(x - p.x, 0, z - p.z).applyQuaternion(_q.set(-q.x, -q.y, -q.z, q.w)); return Math.abs(_v.x) < o.D.r[0] * o.s + r && Math.abs(_v.z) < o.D.r[1] * o.s + r; }

  _events() {
    this.ev.drainContactForceEvents((e) => {
      const a = this.byCol.get(e.collider1()), b = this.byCol.get(e.collider2()), F = e.totalForceMagnitude() / 60; if (!a && !b) return; let at = null; const where = () => { if (at) return at; const A = this.world.getCollider(e.collider1()), B = this.world.getCollider(e.collider2()); if (A && B) this.world.contactPair(A, B, (m) => { if (!at && m.numSolverContacts() > 0) at = m.solverContactPoint(0); }); const o = (a || b).o; return (at ||= { x: o.px ?? o.x, y: (o.y || 0) + .3, z: o.pz ?? o.z }); };
      for (const [h, other] of [[a, b], [b, a]]) {
        if (!h) continue; const o = h.o; if (h.kind === 'prop') { if (o.bolted) { if (!o.D.fix && F * .8 > BOLTED[o.type]) { const p = { ...where() }; this.later.push({ t: 0, f: () => { if (o.bolted && o.body) { this._tear(o); _w.set(o.x - p.x, .1, o.z - p.z).normalize(); if (other?.kind === 'car' && other.o.rb) { const lv = other.o.rb.linvel(), l = Math.hypot(lv.x, lv.z); if (l > .5) _w.set(lv.x / l, .1, lv.z / l); } this.push(o, _w, F * .5, { spin: .9 }); } } }); } continue; } const dv = F / Math.max(1, o.D.kg); if (dv > .9 && this.t - (o.noise || -9) > .12) { o.noise = this.t; const p = where(); this.fx.hit(this._W(p.x, p.y, p.z), o.D.snd, clamp(dv / 9, .06, .8) * clamp(o.D.kg / 40, .35, 1)); } }
        else if (h.kind === 'car') { const dv = F / o.T.kg; if (o.state !== 'loose') { if (other?.kind === 'car' && other.o.state === 'loose' && dv > .5) { const p = { ...where() }, lv = other.o.rb.linvel(); this.later.push({ t: 0, f: () => { if (o.on && o.rb && o.state !== 'loose') { this.freeCar(o); o.rb.applyImpulse({ x: lv.x * other.o.T.kg * .45, y: 0, z: lv.z * other.o.T.kg * .45 }, true); this._dent(o, p, .2); this.damage(o, 14); } } }); } continue; } if (dv < .8) continue; if (this.t - (o.noise || -9) > .1) { o.noise = this.t; const p = { ...where() }; this.fx.crash(this._W(p.x, p.y, p.z), clamp(dv / 7, .1, 1)); if (dv > 1.6 && this.t - (o.dentT || -9) > .25) { o.dentT = this.t; const g = dv; this.later.push({ t: 0, f: () => { if (o.on && o.rb) { this._dent(o, p, clamp(g * .035, .05, .3)); this.damage(o, g * 5.5); } } }); } } }
        else if (h.kind === 'tree' && other?.kind === 'car' && F > 5200) { const lv = other.o.rb?.linvel(); if (lv) this.later.push({ t: 0, f: () => this.fell(o, new THREE.Vector3(lv.x, 0, lv.z).normalize(), F) }); }
      }
    });
  }
  _sync() {
    const M = this.map, P = M.props; this.obstacles.length = 0; this.awake = 0;
    this.world.forEachActiveRigidBody((b) => { b._live = this.t; this.awake++; });
    const Mv = this._mv ||= []; Mv.length = 0; const lv = _w; for (const c of this.cars) if (c.state === 'loose' && c.rb?._live === this.t) { c.rb.linvel(lv); const v = Math.hypot(lv.x, lv.y, lv.z); if (v > .6) { const p = c.rb.worldCom(); Mv.push([p.x, p.z, c.T.hz + 1.2 + v * .12]); } }
    for (const o of this.act) if (o.dyn && o.loose && o.body._live === this.t && o.D.kg > 4) { o.body.linvel(lv); const v = Math.hypot(lv.x, lv.y, lv.z); if (v > .8) { const p = o.body.worldCom(); Mv.push([p.x, p.z, o.D.h * o.s * .5 + .8 + v * .12]); } } for (const f of this.trees) if (f.b._live === this.t) Mv.push([f.x, f.z, f.H * .8]);
    if (Mv.length) for (const o of this.act) if (!o.dyn && !o.bolted) for (const m of Mv) if (Math.abs(o.x - m[0]) < m[2] && Math.abs(o.z - m[1]) < m[2]) { this._wake(o); break; }
    for (const o of this.act) { const b = o.body; if (o.bolted || !o.dyn) continue; if (!o.loose && this.t - o.dynT > 1.5 && Math.abs(x0(this) - o.x) > 2.6) { this._rest(o); continue; } if (b._live !== this.t) continue; if (o.loose && o.D.h > 3.4) { const l = b.linvel(); if (l.y > 1.6) b.setLinvel({ x: l.x, y: 1.6, z: l.z }, true); } /* posts topple, they don't take off */ const p = b.translation(), q = b.rotation(); if (!o.loose) { if (Math.hypot(p.x - o.x, p.z - o.z, p.y - o.y) < .06 && Math.abs(q.x) + Math.abs(q.z) < .05 + Math.abs(o.lean)) continue; this._loosen(o); } o.px = p.x; o.pz = p.z; _m.compose(_v.set(p.x, p.y, p.z), _q.set(q.x, q.y, q.z, q.w), _s.setScalar(o.s)); P.place(o, _m); this._wet(o, b, p); }
    for (const c of this.cars) { if (c.state !== 'loose' || !c.rb) continue; const b = c.rb, T = c.T; if (b._live === this.t || !c.settled) { const p = b.translation(), q = b.rotation(); c.x = p.x; c.y = p.y; c.z = p.z; c.quat.set(q.x, q.y, q.z, q.w); _v.set(0, 0, 1).applyQuaternion(c.quat); c.yawQ = Math.atan2(_v.x, _v.z); _w.set(0, 1, 0).applyQuaternion(c.quat); c.upY = _w.y; const ext = Math.abs(_m.makeRotationFromQuaternion(c.quat).elements[1]) * T.hx + Math.abs(_m.elements[5]) * T.h / 2 + Math.abs(_m.elements[9]) * T.hz, low = c.y + _w.y * T.h / 2 - ext; c.ground = inCity(c.x, c.z) ? (kerbDist(c.x, c.z) > .1 ? CURB : 0) : M.heightAt(c.x, c.z + CITY_Z, c.y + 1); c.air = Math.max(0, low - c.ground); c.moved = true; c.settled = b.isSleeping(); this._wet(c, b, p); } }
    for (const f of this.trees) { if (f.b._live === this.t) this._treeSync(f); }
    // what drivers have to steer around
    const O = this.obstacles, still = (b) => b.isSleeping() || Math.hypot(b.linvel().x, b.linvel().z) < .4;
    for (const c of this.cars) if (c.state === 'loose' && c.rb) { const s = Math.sin(c.yawQ), k = Math.cos(c.yawQ), S = still(c.rb); for (const d of [-.55, .55]) O.push({ x: c.x + s * d * c.T.hz, y: c.y, z: c.z + k * d * c.T.hz, r: c.T.hx * 1.05, still: S }); }
    for (const o of this.loose) if (o.body && o.D.kg > 9 && kerbDist(o.px, o.pz) < .4) { const p = o.body.worldCom(), h = o.D.h * o.s, S = still(o.body); if (h > 2.4) { const q = o.body.rotation(); _v.set(0, 1, 0).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)); for (const e of [-.36, 0, .36]) O.push({ x: p.x + _v.x * h * e, y: 0, z: p.z + _v.z * h * e, r: .45, still: S }); } else O.push({ x: p.x, y: 0, z: p.z, r: Math.min(1, h * .5 + .15), still: S }); }
    for (const f of this.trees) if (kerbDist(f.x, f.z) < 3) { const q = f.b.rotation(); _v.set(0, 1, 0).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)); for (const e of [.15, .4, .7]) O.push({ x: f.x + _v.x * f.H * e, y: 0, z: f.z + _v.z * f.H * e, r: e > .5 ? 1.3 : .5, still: true }); }
  }
  /** Into the bay: a splash, then light things bob and the rest goes down. */
  _wet(o, b, p) { if (p.y > WATER_Y + .1 || inCity(p.x, p.z)) return; if (!o.wet) { o.wet = true; this.fx.splash(this._W(p.x, WATER_Y, p.z), clamp((o.T?.kg || o.D.kg) / 600, .3, 2)); b.setLinearDamping(2.2); b.setAngularDamping(2.5); if (o.D && o.D.kg < 70 && o.D.snd !== 'metal') b.setGravityScale(-.06, true); else b.setGravityScale(.25, true); } else if (o.D && p.y > WATER_Y - .1 && b.gravityScale() < 0) b.setGravityScale(.05, true); else if (o.D && p.y < WATER_Y - .25 && b.gravityScale() > 0 && b.gravityScale() < .1) b.setGravityScale(-.06, true); if (p.y < WATER_Y - 9) { if (o.D) { o.gone = true; this.map.props.mesh.setVisibleAt(o.id, false); this._save(o); this._dropProp(o); } else b.sleep(); } }
  _carLife(dt) {
    let fires = 0; for (const c of [...this.cars]) {
      if (c.stuck > 0 && c.state !== 'drive') c.stuck -= dt; /* (moving cars: the traffic counts it down) */
      if (c.fuse !== undefined) { c.fuse -= dt; c.burn = Math.min(.34, c.burn + dt * .05); if (fires++ < 4) this.fx.burn(this._W(c.x, c.y + c.T.h * .62, c.z), 1, dt); if (c.fuse <= 0) this.explode(c); }
      else if (c.dead) { c.burn = Math.min(.985, c.burn + dt * 1.6); if (c.smokeT > 0) { c.smokeT -= dt; if (fires++ < 4) this.fx.burn(this._W(c.x, c.y + .7, c.z), Math.max(.25, c.smokeT / 45), dt); } } else if (c.smoking) this.fx.smoke(this._W(c.x + Math.sin(c.yawQ ?? c.yaw) * c.T.hz * .7, c.y + c.T.h * .6, c.z + Math.cos(c.yawQ ?? c.yaw) * c.T.hz * .7), dt);
    }
  }
  /** Outlines of whatever has been moved, for walking around it or standing on it (world coordinates). */
  boxes(x, z, r, out) {
    const P = this._bx ||= [], q0 = z - CITY_Z; let n = 0; const add = (px, py, pz, q, hx, hy, hz, ref) => { // centre, rotation, half sizes
      _m.makeRotationFromQuaternion(q); const e = _m.elements, zx = e[8], zz = e[10]; let ux = zx, uz = zz, l = Math.hypot(ux, uz); if (l < .35) { ux = e[0]; uz = e[2]; l = Math.hypot(ux, uz); if (l < .1) { ux = 1; uz = 0; l = 1; } } ux /= l; uz /= l; const eu = Math.abs(e[0] * ux + e[2] * uz) * hx + Math.abs(e[4] * ux + e[6] * uz) * hy + Math.abs(zx * ux + zz * uz) * hz, ev = Math.abs(-e[0] * uz + e[2] * ux) * hx + Math.abs(-e[4] * uz + e[6] * ux) * hy + Math.abs(-zx * uz + zz * ux) * hz, ey = Math.abs(e[1]) * hx + Math.abs(e[5]) * hy + Math.abs(e[9]) * hz;
      const b = P[n] ||= {}; b.x = px; b.z = pz + CITY_Z; b.ux = ux; b.uz = uz; b.hx = eu; b.hz = ev; b.top = py + ey; b.base = py - ey; b.ref = ref; if (b.top - b.base > .12) { out.push(b); n++; } };
    for (const c of this.cars) { if (c.state !== 'loose' || Math.abs(c.x - x) > 9 || Math.abs(c.z - q0) > 9) continue; const T = c.T; _v.set(0, T.h * .5, 0).applyQuaternion(c.quat); if (c.upY > .8 && T.h < 1.9) { add(c.x + _v.x * .62, c.y + _v.y * .64, c.z + _v.z * .62, c.quat, T.hx * .95, T.h * .33, T.hz * .97, c); _v.set(0, T.h * .5, -T.hz * .1).applyQuaternion(c.quat); } add(c.x + _v.x, c.y + _v.y, c.z + _v.z, c.quat, T.hx * (c.upY > .8 && T.h < 1.9 ? .8 : .95), T.h * .48, T.hz * (c.upY > .8 && T.h < 1.9 ? .42 : .96), c); }
    for (const o of this.loose) { if (!o.body || o.D.kg <= this.shove || o.D.kg < 12 || Math.abs(o.px - x) > 8 || Math.abs(o.pz - q0) > 8) continue; const p = o.body.translation(), q = o.body.rotation(), h = o.D.h * o.s / 2, R = o.D.r; _q2.set(q.x, q.y, q.z, q.w); _v.set(0, h, 0).applyQuaternion(_q2); add(p.x + _v.x, p.y + _v.y, p.z + _v.z, _q2, (Array.isArray(R) ? R[0] : R) * o.s, h, (Array.isArray(R) ? R[1] : R) * o.s, o); }
    for (const f of this.trees) { if (Math.abs(f.x - x) > 12 || Math.abs(f.z - q0) > 12) continue; const p = f.b.translation(), q = f.b.rotation(); _q2.set(q.x, q.y, q.z, q.w); _v.set(0, f.H * .3, 0).applyQuaternion(_q2); add(p.x + _v.x, p.y + _v.y, p.z + _v.z, _q2, f.r, f.H * .3, f.r, f); }
    return out;
  }
  /** A light thing that gives way instead of stopping the player? (asked by the collision world) */
  gives(c) { const o = c.prop; return !!(o && o.body && !o.bolted && o.D.kg <= this.shove); }
  /** Everything back in its place (a chapter starts, or the player leaves). */
  reset() { for (const o of [...this.loose]) this.restore(o); for (const o of this.darkened || []) o.dark = false; this.darkened = null; for (const c of [...this.cars]) { const l = c.state === 'loose'; this._dropCar(c); if (l) { if (c._spot) c._spot.off = false; this.map.fleet.remove(c); } } for (const f of this.trees) { this._dropTree(f); } this.trees.length = 0; this.jets.length = 0; this.later.length = 0; }
}
/** Bursts into pieces when hit hard: what the pieces sound like. */
const SMASH = { crate: 'wood', carton: 'soft', fruit: 'wood', aboard: 'wood', chair: 'metal', trash: 'soft', fence: 'wood', fenceWood: 'wood', pallet: 'wood', barrierA: 'wood', load: 'wood', picnic: 'wood', bench: 'wood', planterBox: 'wood', bedA: 'stone', bedB: 'stone', bedC: 'stone' };
