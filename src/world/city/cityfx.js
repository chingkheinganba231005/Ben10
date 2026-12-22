// What it looks and sounds like when the city gets hurt: chips and splinters, broken glass, sparks, burning cars,
// explosions, scorch marks, cracks in walls, a hydrant's fountain, splashes in the bay. The physics calls these.
import * as THREE from 'three';
import { glowTexture } from '../../game/space.js';
import { CITY_Z } from './plan.js';
import { glassUniforms } from './glass.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b), pick = (a) => a[Math.floor(Math.random() * a.length)], clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const SOUND = { metal: ['hit_metal1', 'hit_metal2', 'hit_metal3'], wood: ['hit_wood1', 'hit_wood2'], stone: ['hit_stone1', 'thud2'], soft: ['thud1', 'thud2'], car: ['hit_metal1', 'thud2', 'hit_metal3'], glass: ['glass1', 'glass2', 'glass3'] };
const FALL = { metal: ['fall_metal1', 'fall_metal2'], wood: ['break_wood1', 'break_wood2', 'fall_wood1'], stone: ['fall_stone1', 'hit_stone1'], soft: ['thud1'] };
/** What the pieces are made of: colour(s), shape. */
const STUFF = { wood: { c: [0x8a6238, 0x6f4c2a, 0xa27a4a], s: [.05, .04, .22] }, metal: { c: [0x6d7478, 0x4c5356, 0x8d9396], s: [.08, .015, .1] }, glass: { c: [0xcfe6ea, 0xb4d6de, 0xe8f6f8], s: [.06, .008, .07] }, stone: { c: [0x9a958b, 0x807b72, 0xb2ada2], s: [.09, .07, .08] }, soft: { c: [0xb89a6c, 0xd8cdb4, 0x9a7d50], s: [.12, .006, .12] }, soil: { c: [0x4a3422, 0x5c4630, 0x35261a], s: [.07, .05, .06] }, leaf: { c: [0x5e8a2c, 0x7aa63a, 0x46701f], s: [.07, .004, .1] }, paint: { c: [0xb02a22, 0x2f5fa8, 0xd8b52c, 0xe2e2de, 0x2c2e30], s: [.1, .012, .13] } };
const TYPE = { hydrant: ['metal', 0xb8261c], mailbox: ['metal', 0x20497e], news: ['metal', 0xc8642a], tree: ['leaf'], fruit: ['wood'], carton: ['soft'], trash: ['soft'], signal: ['metal'], cabinet: ['metal'], bedA: ['leaf', 0xd8422e], bedB: ['leaf', 0xa06ab8], bedC: ['leaf', 0xe8a03a] };

/** Round soft stains on the ground (scorch marks, wet patches) and cracks on walls, drawn in one go each. */
class Marks {
  constructor(tex, max, opts = {}) { this.max = max; this.i = 0; const m = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10, ...opts }); this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, max); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1; this.mesh.count = 0; }
  /** at p, facing n (unit), size metres, turned by a. */
  add(p, n, size, a = rnd(6.28), tint = 0xffffff) { const k = this.i++ % this.max; _q.setFromUnitVectors(_s.set(0, 0, 1), n); _q.multiply(new THREE.Quaternion().setFromAxisAngle(_s.set(0, 0, 1), a)); this.mesh.setMatrixAt(k, _m.compose(_d.copy(p).addScaledVector(n, .012), _q, _s.setScalar(size))); this.mesh.setColorAt(k, _c.setHex(tint)); this.mesh.count = Math.min(this.i, this.max); this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true; }
  clear() { this.i = 0; this.mesh.count = 0; }
}
function canvas(n, f) { const c = document.createElement('canvas'); c.width = c.height = n; f(c.getContext('2d'), n); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const scorchTexture = () => canvas(256, (x, n) => {
  const h = n / 2; for (let i = 0; i < 260; i++) { const a = rnd(6.283), r = h * Math.pow(Math.random(), .8) * .92, w = rnd(26, 6) * (1.2 - r / h); x.fillStyle = `rgba(${14 + rnd(12)},${11 + rnd(9)},${9 + rnd(8)},${.34 * (1 - r / h) + .02})`; x.beginPath(); x.ellipse(h + Math.cos(a) * r, h + Math.sin(a) * r, w * 1.7, w * .8, a, 0, 7); x.fill(); }
  for (let i = 0; i < 70; i++) { const a = rnd(6.283), r0 = h * rnd(.5, .2), r1 = h * rnd(.97, .6); x.strokeStyle = `rgba(16,12,10,${rnd(.3, .08)})`; x.lineWidth = rnd(5, 1); x.beginPath(); x.moveTo(h + Math.cos(a) * r0, h + Math.sin(a) * r0); x.lineTo(h + Math.cos(a + rnd(.1, -.1)) * r1, h + Math.sin(a) * r1); x.stroke(); }
  const g = x.createRadialGradient(h, h, h * .55, h, h, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = g; x.fillRect(0, 0, n, n);
});
const crackTexture = () => canvas(256, (x, n) => {
  const h = n / 2; x.lineCap = 'round'; const g = x.createRadialGradient(h, h, 2, h, h, h * .42); g.addColorStop(0, 'rgba(26,22,18,.95)'); g.addColorStop(.45, 'rgba(48,42,36,.75)'); g.addColorStop(1, 'rgba(60,54,46,0)'); x.fillStyle = g; x.beginPath(); for (let i = 0; i <= 22; i++) { const a = i / 22 * 6.283, r = h * rnd(.42, .22); x.lineTo(h + Math.cos(a) * r, h + Math.sin(a) * r); } x.fill();
  const grow = (px, py, a, len, w, d) => { if (len < 5 || d > 5) return; const qx = px + Math.cos(a) * len, qy = py + Math.sin(a) * len; if (Math.hypot(qx - h, qy - h) > h * .95) return; x.strokeStyle = `rgba(22,18,15,${.85 - d * .1})`; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(qx, qy); x.stroke(); x.strokeStyle = 'rgba(235,228,214,.28)'; x.lineWidth = w * .5; x.beginPath(); x.moveTo(px + w * .7, py + w * .7); x.lineTo(qx + w * .7, qy + w * .7); x.stroke(); grow(qx, qy, a + rnd(.55, -.55), len * rnd(.98, .7), w * .8, d + 1); if (Math.random() < .5) grow(qx, qy, a + rnd(1.1, .5) * (Math.random() < .5 ? 1 : -1), len * .7, w * .6, d + 1); };
  for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283 + rnd(.4); grow(h + Math.cos(a) * h * .16, h + Math.sin(a) * h * .16, a, h * rnd(.3, .16), rnd(5, 2.5), 0); }
});

/** Little solid pieces that fly, bounce once or twice and vanish. One draw call. */
class Chips {
  constructor(heightAt, max = 220) {
    const g = new THREE.IcosahedronGeometry(1, 0), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const h = Math.abs(Math.sin(P.getX(i) * 12.9 + P.getY(i) * 78.2 + P.getZ(i) * 37.7) * 43758.5) % 1; P.setXYZ(i, P.getX(i) * (.75 + h * .5), P.getY(i) * (.75 + h * .5), P.getZ(i) * (.75 + h * .5)); } g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ flatShading: true }), max); this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.count = 0; this.list = []; this.max = max; this.heightAt = heightAt; this.mesh.setColorAt(0, _c.setHex(0xffffff));
  }
  /** n pieces of stuff at p, thrown along dir (or all round). */
  spawn(p, n, stuff, { dir = null, speed = 4, spread = .4, size = 1, tint = null, fire = 0, up = 1 } = {}) {
    const S = STUFF[stuff] || STUFF.metal; for (let i = 0; i < n; i++) { if (this.list.length >= this.max) this.list.shift(); const a = rnd(6.283), v = speed * rnd(1.2, .35), k = size * rnd(1.5, .6);
      this.list.push({ x: p.x + rnd(spread, -spread), y: p.y + rnd(spread, -spread) * .7, z: p.z + rnd(spread, -spread), vx: Math.cos(a) * v * (dir ? .5 : 1) + (dir ? dir.x * speed : 0), vy: (rnd(1.1, .25) * speed * .7 + 1.2) * up, vz: Math.sin(a) * v * (dir ? .5 : 1) + (dir ? dir.z * speed : 0), rx: rnd(6.28), ry: rnd(6.28), wx: rnd(16, -16), wy: rnd(16, -16), sx: S.s[0] * k, sy: S.s[1] * k, sz: S.s[2] * k, c: tint !== null && Math.random() < .6 ? tint : pick(S.c), life: rnd(3.4, 1.8) * (stuff === 'glass' ? 3 : 1), g: stuff === 'leaf' ? 2.2 : 13, h: null, fire: i < fire }); }
  }
  update(dt, particles) {
    const L = this.list, M = this.mesh; let n = 0; for (const q of L) {
      q.life -= dt; if (q.life <= 0) continue; if (!q.rest) { q.vy -= q.g * dt; if (q.g < 5) { q.vx *= 1 - dt * 2; q.vz *= 1 - dt * 2; q.vy = Math.max(q.vy, -1.1); } q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.rx += q.wx * dt; q.ry += q.wy * dt;
        if (q.vy < 0) { if (q.h === null || q.y < q.h + .4) q.h = this.heightAt(q.x, q.z, q.y + .4); if (q.y < q.h + q.sy) { q.y = q.h + q.sy; if (q.vy < -1.6) { q.vy *= -.32; q.vx *= .55; q.vz *= .55; q.wx *= .5; q.wy *= .5; q.h = null; } else { q.rest = true; q.rx = Math.round(q.rx / Math.PI) * Math.PI; } } } }
      if (q.fire && Math.random() < dt * 40) particles.flame(q, .5, .05); const k = Math.min(1, q.life * 2.5); M.setMatrixAt(n, _m.compose(_p.set(q.x, q.y, q.z), _q.setFromEuler(_e.set(q.rx, q.ry, 0)), _s.set(q.sx * k, q.sy * k, q.sz * k))); M.setColorAt(n, _c.setHex(q.c)); L[n++] = q; }
    L.length = n; M.count = n; if (n) { M.instanceMatrix.needsUpdate = true; M.instanceColor.needsUpdate = true; }
  }
}

export class CityFX {
  /** g: the game ({ scene, camera, particles, audio, rig, input, world }); map: the CityMap. */
  constructor(g, map) {
    this.g = g; this.map = map; this.group = new THREE.Group(); this.group.name = 'cityfx'; map.group.add(this.group); const H = (x, z, y) => map.heightAt(x, z, y);
    this.chips = new Chips(H); this.scorch = new Marks(scorchTexture(), 28); this.cracks = new Marks(crackTexture(), 40); this.group.add(this.chips.mesh, this.scorch.mesh, this.cracks.mesh); this.flashes = []; this._said = {}; this.acc = {}; this.jetV = 0; this.fireV = 0;
  }
  attach(phys) { const f = phys.fx; for (const k of ['hit', 'break', 'explode', 'burn', 'smoke', 'jet', 'splash', 'sparks', 'crash', 'alarm', 'wall']) f[k] = (...a) => this[k](...a); }

  // ---- sound: louder when near, from the side it happens on, and never twenty at once
  _dist(p) { return this.g.camera.position.distanceTo(p); }
  say(name, p, volume = 1, rate = 1, { reverb = .18, gap = .05, reach = 11 } = {}) {
    const A = this.g.audio; if (!A?.ready) return; const now = performance.now() / 1000, d = this._dist(p); if (now - (this._said[name] ?? -9) < gap) return; const v = volume * reach / (reach + d * d / 14); if (v < .012) return; this._said[name] = now;
    _d.copy(p).sub(this.g.camera.position).normalize(); _r.set(1, 0, 0).applyQuaternion(this.g.camera.quaternion); A.play(name, { volume: Math.min(1, v), rate, reverb: reverb + Math.min(.3, d / 120), pan: _d.dot(_r) * Math.min(.75, d / 8), delay: d > 25 ? d / 340 : 0 });
  }

  // ---- blows
  hit(p, kind, k = .4) { if (k > .34) this.panes(p, .7, 1, .3 + k * .8, k); this.say(pick(SOUND[kind] || SOUND.metal), p, .25 + k * .75, rnd(1.15, .85) - k * .12); if (k > .3) { const P = this.g.particles; if (kind === 'metal' || kind === 'car') P.burst(p, Math.round(6 + k * 16), [3, 2.2, 1.1], 4 + k * 5, .4, .045, 9); this._dust(p, k, .5); if (k > .45) this.chips.spawn(p, Math.round(k * 9), kind === 'car' ? 'paint' : kind, { speed: 3 + k * 4 }); } }
  /** Someone is hit (land = false) or hits the ground: a dull thud, and a little dust where they land. */
  body(p, k, land = false) { this.say(pick(SOUND.soft), p, .2 + k * .6, rnd(1.05, .8), { gap: .06 }); if (land && k > .2) for (let i = 0; i < 2 + k * 3; i++) this.g.particles.smokePuff(_p.copy(p).add(_s.set(rnd(.4, -.4), rnd(.08, 0), rnd(.4, -.4))), .28 + k * .3, .6, .07 + k * .08); }
  _dust(p, k = .5, tone = .55) { for (let i = 0; i < 2 + k * 5; i++) this.g.particles.smokePuff(_p.copy(p).add(_s.set(rnd(.5, -.5), rnd(.2, -.1), rnd(.5, -.5))), .5 + k * .9, tone, .16 + k * .14); }
  break(p, type, snd = 'metal', dir = null) { const T = TYPE[type] || [snd === 'soft' ? 'soft' : snd]; this.say(pick(FALL[snd] || FALL.metal), p, .75, rnd(1.1, .85), { gap: .09 }); this.chips.spawn(p, type === 'tree' ? 34 : T[0] === 'metal' ? 9 : 16, T[0], { dir, speed: 3.6, size: T[0] === 'metal' ? 1 : 1.25, tint: T[1] ?? null, up: type === 'tree' ? 1.6 : 1 }); this._dust(p, .5); if (type === 'tree') this.chips.spawn(p, 10, 'wood', { speed: 3 }); if (type.startsWith('bed')) { this.chips.spawn(p, 26, 'leaf', { dir, speed: 4.4, spread: .9, size: 1.1, tint: T[1], up: 1.5 }); this.chips.spawn(p, 22, 'soil', { dir, speed: 3.4, spread: .8 }); this.scorch.add(_p.set(p.x, this.map.heightAt(p.x, p.z), p.z), _r.set(0, 1, 0), 3.2, rnd(6.28), 0x9a6a42); } }
  crash(p, k) { this.say(k > .45 ? pick(['crash1', 'crash2']) : pick(SOUND.car), p, .3 + k * .8, rnd(1.12, .88) - k * .06, { gap: k > .45 ? .28 : .07, reach: 16 }); const P = this.g.particles; P.burst(p, Math.round(8 + k * 26), [3, 2.1, 1], 4 + k * 6, .45, .045, 9); if (k > .35) { this.chips.spawn(p, Math.round(4 + k * 10), 'glass', { speed: 3.5 + k * 3 }); this.chips.spawn(p, Math.round(k * 7), 'paint', { speed: 3 + k * 3 }); if (Math.random() < k) this.say(pick(SOUND.glass), p, .5, rnd(1.1, .9), { gap: .25 }); } if (k > .22) this.panes(p, 1.1, k > .6 ? 2 : 1, .6 + k * 1.5, k); this._shake(p, k * .35); }
  _shake(p, k) { const d = this._dist(p); if (d < 34) { this.g.rig.shake(k * Math.min(1, 9 / Math.max(4, d))); this.g.input?.rumble?.(Math.min(1, k * 1.4 * Math.min(1, 8 / d)), 140 + k * 160); } }
  sparks(p, n = 30) { this.g.particles.burst(p, n, [2.4, 2.8, 3.4], 5, .5, .05, 8); this.say('hit_metal2', p, .3, 1.7); this.g.audio?.beep?.(1700, .05, .06); }
  alarm(p) { for (let i = 0; i < 5; i++) setTimeout(() => this.say('horn2', p, .5, 1.12, { gap: 0 }), i * 620); }
  honk(p, i = 0) { this.say('horn' + (1 + i % 3), p, .5, rnd(1.03, .97), { gap: .5, reach: 14 }); }

  /** A window breaks at p (world), its hole about r across, the splinters flying along dir. Ten broken places at most; the one farthest off is glazed anew. */
  shatter(p, r, dir, k = .5, loud = true) {
    const H = this.holes ||= []; for (const h of H) if (h.p.distanceTo(p) < Math.max(h.r, r) * .55) { if (h.r < 2.4) { h.r = Math.min(2.4, h.r + r * .3); this._glaze(); } return false; }
    if (H.length >= 10) { let f = 0, m = -1; H.forEach((h, i) => { const d = this._dist(h.p); if (d > m) { m = d; f = i; } }); H.splice(f, 1); } H.push({ p: p.clone(), r }); this._glaze();
    this.chips.spawn(p, Math.round(8 + k * 16), 'glass', { dir, speed: 1.6 + k * 3.2, spread: r * .55, size: 1.5, up: .7 }); this.g.particles.burst(p, Math.round(6 + k * 10), [1.5, 1.7, 1.8], 2.5 + k * 3, .5, .035, 9); if (loud) this.say(pick(SOUND.glass), p, .5 + k * .45, rnd(1.12, .86), { gap: .07, reach: 18 }); return true;
  }
  _glaze() { const U = glassUniforms.uHole.value, H = this.holes; H.forEach((h, i) => U[i].set(h.p.x, h.p.y, h.p.z, h.r)); glassUniforms.uHoleN.value = H.length; }
  /** Glass near a blow or a bang gives way: up to n panes within r of p (world). */
  panes(p, r, n, size, k, dir) {
    const L = this.map.buildings.glassNear(p.x, p.y, p.z - CITY_Z, r, this._pl ||= []); let c = 0; for (let i = 0; i < L.length && c < n; i++) { const g = L[i]; if (g.cy > p.y + r * .8) continue; const near = g.d < .5, q = _p.set(near ? g.x : g.cx, Math.min(near ? g.y : g.cy, 60), (near ? g.z : g.cz) + CITY_Z), R = Math.min(size, Math.max(.35, Math.min(g.w, g.h) * .62)); if (this.shatter(q.clone(), R, dir || _r.set(g.nx, 0, g.nz).clone(), k, c < 2)) c++; } return c;
  }
  /** A wall takes a punch or a fireball. n: facing out. */
  wall(p, n, k, heat = false) { if (this.panes(p, .75, 1 + (k > .7), .5 + k * 1.1, k, n)) { if (heat) this.scorch.add(p, n, 1.2 + k * 1.6); return; } if (heat) this.scorch.add(p, n, 1.6 + k * 2.2); else { this.cracks.add(p, n, .9 + k * 1.9); this.chips.spawn(p.clone().addScaledVector(n, .15), Math.round(6 + k * 14), 'stone', { dir: n, speed: 2.4 + k * 2.4, size: 1 + k * .6 }); this._dust(p.clone().addScaledVector(n, .3), k); this.say(pick(['hit_stone1', 'fall_stone1']), p, .5 + k * .5, rnd(1, .75)); } }

  explode(p, size = 1.6) {
    const { particles: P, world } = this.g, H = this.map.heightAt(p.x, p.z, p.y + .5); this._flash(p, 7 * size, [3.2, 2.2, 1.2], .16); this._flash(p, 4.2 * size, [2.6, 1.2, .35], .42); this._shock(p, H, size);
    for (let i = 0; i < 30 * size; i++) { const a = rnd(6.283), b = rnd(1.3), v = rnd(7, 1.5) * size, hot = Math.random(); P.fire.spawn({ pos: { x: p.x + rnd(.5, -.5), y: p.y + rnd(.6), z: p.z + rnd(.5, -.5) }, vel: { x: Math.cos(a) * Math.cos(b) * v, y: Math.sin(b) * v * .9 + 1, z: Math.sin(a) * Math.cos(b) * v }, life: rnd(.95, .4), size: [1.1 * size, 3.1 * size], color: hot > .55 ? [3.4, 2.5, 1.1] : [2.8, 1.2, .3], color2: [1.1, .2, .03], alpha: [.95, 0], drag: 3.2, buoyancy: 3.4, spin: 3, turb: 2 }); }
    for (let i = 0; i < 15 * size; i++) { const a = rnd(6.283), v = rnd(3.4, .6) * size; P.smoke.spawn({ pos: { x: p.x + Math.cos(a) * rnd(1.2), y: p.y + rnd(1.4), z: p.z + Math.sin(a) * rnd(1.2) }, vel: { x: Math.cos(a) * v, y: rnd(5.4, 1.4), z: Math.sin(a) * v }, life: rnd(5.2, 2.4), size: [1.2 * size, 4.6 * size], color: [.05, .042, .038], color2: [.17, .16, .155], alpha: [.62, 0], drag: 1.7, buoyancy: 1.1, spin: .9, turb: .5 }); }
    for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; P.smoke.spawn({ pos: { x: p.x + Math.cos(a) * .9, y: H + .25, z: p.z + Math.sin(a) * .9 }, vel: { x: Math.cos(a) * 6.5 * size, y: .7, z: Math.sin(a) * 6.5 * size }, life: rnd(1.7, .9), size: [.7 * size, 2.5 * size], color: [.5, .46, .41], color2: [.6, .57, .52], alpha: [.34, 0], drag: 3.4, buoyancy: .2, spin: 1 }); }
    P.burst(p, Math.round(54 * size), [3.4, 1.9, .6], 11 * size, 1, .075, 10); this.chips.spawn(p, 20, 'metal', { speed: 9, spread: .9, size: 1.5, fire: 5, up: 1.25 }); this.chips.spawn(p, 14, 'glass', { speed: 8 }); this.chips.spawn(p, 9, 'paint', { speed: 8, size: 1.4 });
    const L = world.fxLight2, I = 62 * size; L.color.setHex(0xff9340); L.position.copy(p).setY(p.y + 1.6); L.distance = 20 * size; L.intensity = I; let t = 0; const f = (dt) => { t += dt; L.intensity = Math.max(0, I * (1 - t / .5) ** 2); if (t >= .5) { L.intensity = 0; this.g.updaters.delete(f); } }; this.g.updaters.add(f);
    this.panes(p, 7.5 * size, 5, 2.1, 1); this.map.lawn?.wave(p.x, p.z - CITY_Z, 1.4);
    this.scorch.add(_p.set(p.x, H, p.z), _r.set(0, 1, 0), 3.9 * size); this.say('city_boom', p, 1, rnd(1.06, .92), { gap: .08, reach: 40, reverb: .4 }); this.say(pick(SOUND.glass), p, .6, .95, { gap: .1, reach: 16 }); this._shake(p, .95);
  }
  _flash(p, size, col, life) { this.tex ||= glowTexture(); const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: _c.setRGB(...col).clone(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); m.position.copy(p); this.group.add(m); this.flashes.push({ m, size, life, t: 0 }); }
  _shock(p, h, size) { this.ringG ||= new THREE.RingGeometry(.82, 1, 56).rotateX(-Math.PI / 2); const m = new THREE.Mesh(this.ringG, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.5, .9), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.position.set(p.x, h + .12, p.z); this.group.add(m); this.flashes.push({ m, size: 7.5 * size, life: .42, t: 0, ring: true }); }

  // ---- things that go on for a while (called every frame while they last)
  _rate(key, n, dt) { const a = (this.acc[key] || 0) + n * dt, k = Math.floor(a); this.acc[key] = a - k; return k; }
  burn(p, k, dt) { const d = this._dist(p); if (d > 90) return; const P = this.g.particles, near = d < 45 ? 1 : .5; for (let i = this._rate('f', 26 * k * near, dt); i > 0; i--) P.flame(_p.copy(p).add(_s.set(rnd(.8, -.8), rnd(.1, -.35), rnd(.8, -.8))), 1.25 * (.55 + k * .6), .45); for (let i = this._rate('s', 6.5 * near, dt); i > 0; i--) P.smoke.spawn({ pos: { x: p.x + rnd(.5, -.5), y: p.y + .7, z: p.z + rnd(.5, -.5) }, vel: { x: rnd(.3, -.3), y: rnd(2.6, 1.5), z: rnd(.3, -.3) }, life: rnd(5, 3), size: [.8, 4.4], color: [.045, .04, .038], color2: [.2, .19, .185], alpha: [.5 * (.5 + k * .5), 0], drag: .35, buoyancy: .5, spin: .8, turb: .5 }); if (Math.random() < dt * 3 * k) P.ember(p, 1.2); this.fireV = Math.max(this.fireV, k * 9 / (9 + d * d / 20)); }
  smoke(p, dt) { if (this._dist(p) > 70) return; for (let i = this._rate('h', 5, dt); i > 0; i--) this.g.particles.smokePuff(p, .75, .42, .3); }
  jet(p, k, first) {
    const P = this.g.particles, d = this._dist(p); if (first) { this.say('splash', p, .5, 1.25); this.scorch.add(_p.set(p.x, p.y, p.z), _r.set(0, 1, 0), 5.5, 0, 0x8d9298); } if (d > 85) return; this.jetV = Math.max(this.jetV, k * 10 / (10 + d * d / 16)); const dt = Math.min(.05, this.dt || .016);
    for (let i = this._rate('c', 70 * k * (d < 40 ? 1 : .5), dt); i > 0; i--) P.smoke.spawn({ pos: { x: p.x + rnd(.06, -.06), y: p.y + rnd(.5, .1), z: p.z + rnd(.06, -.06) }, vel: { x: rnd(.25, -.25), y: rnd(10.2, 9) * (.35 + k * .65), z: rnd(.25, -.25) }, life: rnd(.75, .5), size: [.26, .5], color: [.7, .82, .9], color2: [.86, .93, .97], alpha: [.95, .35], drag: .1, buoyancy: -9.8, spin: 4 }); // the solid part of the fountain
    for (let i = this._rate('j', 85 * k * (d < 40 ? 1 : .5), dt); i > 0; i--) { const a = rnd(6.283), s = rnd(1.15); P.smoke.spawn({ pos: { x: p.x + rnd(.08, -.08), y: p.y + .2, z: p.z + rnd(.08, -.08) }, vel: { x: Math.cos(a) * s, y: rnd(10.4, 8.2) * (.35 + k * .65), z: Math.sin(a) * s }, life: rnd(1.5, 1.2), size: [.16, .75], color: [.78, .87, .93], color2: [.9, .95, .98], alpha: [.7, .14], drag: .12, buoyancy: -9.8, spin: 3 }); }
  }
  splash(p, k) { const P = this.g.particles; this.say('splash', p, .5 + k * .4, 1.15 - k * .15, { reach: 16 }); for (let i = 0; i < 20 + k * 26; i++) { const a = rnd(6.283), s = rnd(2.6) * (.5 + k * .5); P.smoke.spawn({ pos: { x: p.x + Math.cos(a) * .4 * k, y: p.y + .05, z: p.z + Math.sin(a) * .4 * k }, vel: { x: Math.cos(a) * s, y: rnd(6.2, 2) * (.5 + k * .4), z: Math.sin(a) * s }, life: rnd(1.3, .6), size: [.2, .9 * (.6 + k * .4)], color: [.88, .94, .97], color2: [.94, .98, 1], alpha: [.6, 0], drag: .4, buoyancy: -9, spin: 2 }); } this._ripple(p, k); }
  /** A stroke or a step in the water: one ring, a few drops, a soft splash. */
  wade(p, k = .4) { const P = this.g.particles; this.say('splash', p, .05 + k * .16, 1.5 + rnd(.35), { gap: .2 }); for (let i = 0; i < 3 + k * 10; i++) { const a = rnd(6.283), s = rnd(1.1) * (.4 + k); P.smoke.spawn({ pos: { x: p.x + Math.cos(a) * .2, y: p.y + .04, z: p.z + Math.sin(a) * .2 }, vel: { x: Math.cos(a) * s, y: rnd(2.4, .8) * (.5 + k * .5), z: Math.sin(a) * s }, life: rnd(.6, .3), size: [.05, .2 + k * .2], color: [.88, .94, .97], color2: [.94, .98, 1], alpha: [.5, 0], drag: .4, buoyancy: -9, spin: 2 }); } this._ripple(p, k * .5, 1); }
  /** A drop of water running off somebody. */
  drop(p) { this.g.particles.smoke.spawn({ pos: { x: p.x, y: p.y, z: p.z }, vel: { x: rnd(.2, -.2), y: -.4, z: rnd(.2, -.2) }, life: .45, size: [.022, .03], color: [.80, .90, .95], color2: [.85, .93, .97], alpha: [.8, .3], drag: .1, buoyancy: -9 }); }
  /** Fire meets water. */
  steam(p, k = .5) { const P = this.g.particles; for (let i = 0; i < 1 + k * 8; i++) P.smoke.spawn({ pos: { x: p.x + rnd(.5, -.5) * k, y: p.y + rnd(.3), z: p.z + rnd(.5, -.5) * k }, vel: { x: rnd(.5, -.5), y: rnd(1.8, .7), z: rnd(.5, -.5) }, life: rnd(1.6, .8), size: [.3 + k * .3, 1.3 + k], color: [.86, .89, .91], color2: [.95, .96, .97], alpha: [.32, 0], drag: .9, buoyancy: .9, spin: 1.2 }); }
  _ripple(p, k, n = 3) { for (let j = 0; j < n; j++) { this.ringG ||= new THREE.RingGeometry(.82, 1, 56).rotateX(-Math.PI / 2); const m = new THREE.Mesh(this.ringG, new THREE.MeshBasicMaterial({ color: 0xdfeef2, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); m.position.copy(p).setY(p.y + .06); this.group.add(m); this.flashes.push({ m, size: (2 + j * 1.4) * (.6 + k * .5), life: 1.5 + j * .3, t: -j * .22, ring: true, a: .4 }); } }

  update(dt) {
    this.dt = dt; this.chips.update(dt, this.g.particles); for (let i = this.flashes.length - 1; i >= 0; i--) { const f = this.flashes[i]; f.t += dt; if (f.t < 0) continue; const k = f.t / f.life; if (k >= 1) { f.m.removeFromParent(); f.m.material.dispose(); this.flashes.splice(i, 1); continue; } const e = 1 - (1 - k) ** 3; f.m.scale.setScalar(f.size * (f.ring ? .08 + e : .35 + e * .65)); f.m.material.opacity = (f.a || 1) * (1 - k) ** (f.ring ? 1.4 : 2); }
    const A = this.g.audio; if (A?.ready) { for (const [src, v, vol, n] of [['amb_water', this.jetV, .8, 'jet'], ['flameLoop', this.fireV, .7, 'flameLoop']]) { const key = '_l' + n; if (v > .02 && !this[key]) { this[key] = true; if (!A.loops[n]) { A.loop(src, 0.0001, 'sfx', n); this[key + 'o'] = true; } } if (this[key] && this[key + 'o']) { A.setLoopVolume(n, Math.min(1, v) * vol, .25); if (v <= .02) { this[key] = this[key + 'o'] = false; A.stopLoop(n, .5); } } else if (v <= .02) this[key] = false; } } this.jetV = 0; this.fireV = 0;
  }
  clear() { this.scorch.clear(); this.cracks.clear(); if (this.holes?.length) { this.holes.length = 0; this._glaze(); } /* (new windows) */ this.chips.list.length = 0; for (const f of this.flashes) { f.m.removeFromParent(); f.m.material.dispose(); } this.flashes.length = 0; }
}
