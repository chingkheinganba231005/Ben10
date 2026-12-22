// Someone knocked off their feet: eleven rigid bodies joined at the waist, neck, shoulders, elbows, hips and knees. They
// start from the pose and speed the person had, tumble with the rest of the city's physics, and write the bones back.
import { B, PAR } from './people.js';

const NB = 22, mul = (o, a, b, i = 0, j = 0, k = 0) => { const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3]; o[k] = aw * bx + ax * bw + ay * bz - az * by; o[k + 1] = aw * by - ax * bz + ay * bw + az * bx; o[k + 2] = aw * bz + ax * by - ay * bx + az * bw; o[k + 3] = aw * bw - ax * bx - ay * by - az * bz; };
const rot = (o, q, x, y, z, i = 0) => { const a = q[i], b = q[i + 1], c = q[i + 2], w = q[i + 3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); o[0] = x + w * tx + b * tz - c * ty; o[1] = y + w * ty + c * tx - a * tz; o[2] = z + w * tz + a * ty - b * tx; return o; };
/** [bone, bone at the other end, radius, kg] */
const PARTS = [[0, -1, .115, 13], [2, -1, .125, 24], [5, -1, .105, 5], [7, 8, .043, 2.5], [8, 9, .037, 2], [15, 16, .043, 2.5], [16, 17, .037, 2], [10, 11, .072, 8], [11, 12, .052, 4.6], [18, 19, .072, 8], [19, 20, .052, 4.6]];
/** Ball joints: [parent, child, pivot bone, limb's direction in the T-pose, middle of its reach, how far it can swing, how far it can twist]. */
const n3 = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
const BALL = [[0, 1, 2, [0, 1, 0], n3([0, 1, .15]), .55, .5], [1, 2, 4, [0, 1, 0], n3([0, 1, .12]), .6, .8], [1, 3, 7, [1, 0, 0], n3([.7, -.5, .5]), 1.45, 1.1], [1, 5, 15, [-1, 0, 0], n3([-.7, -.5, .5]), 1.45, 1.1], [0, 7, 10, [0, -1, 0], n3([.16, -.85, .5]), .95, .5], [0, 9, 18, [0, -1, 0], n3([-.16, -.85, .5]), .95, .5]];
/** Hinges: [parent, child, pivot bone, axis, most it bends]. */
const HINGE = [[3, 4, 8, [0, -1, 0], 2.35], [5, 6, 16, [0, 1, 0], 2.35], [7, 8, 11, [1, 0, 0], 2.3], [9, 10, 19, [1, 0, 0], 2.3]];
/** Which body moves a bone (two: halfway between them). */
const BY = [[0], [0, 1], [1], [1], [1, 2], [2], [1], [3], [4], [4], [7], [8], [8], [8], [1], [5], [6], [6], [9], [10], [10], [10]];
const _a = [0, 0, 0], _b = [0, 0, 0], _q = [0, 0, 0, 1], _r = [0, 0, 0, 1], V = (x, y, z) => ({ x, y, z });
const _M = new Float32Array(25 * 9);

export class Ragdoll {
  /** v: speed they are sent off with; group: collision groups for the bodies. */
  constructor(phys, person, v, { spin = 1, group }) {
    const R = phys.R, W = this.W = phys.world, p = this.p = person, J = p.J, s = p.s; this.phys = phys; this.age = 0; this.still = 0; this.v = 0; this.b = []; this.q = new Float32Array(NB * 4); this.T = new Float32Array(25 * 3);
    p.pose(0); p.world(this.q, this.T); const q = this.q, T = this.T, start = PARTS.map(([b]) => [q[b * 4], q[b * 4 + 1], q[b * 4 + 2], q[b * 4 + 3]]);
    // elbows and knees only bend one way: take whatever else the clip had out of them
    this.bend = HINGE.map(([a, c, , ax, max]) => { _q[0] = -start[a][0]; _q[1] = -start[a][1]; _q[2] = -start[a][2]; _q[3] = start[a][3]; mul(_r, _q, start[c]); let g = 2 * Math.atan2(_r[0] * ax[0] + _r[1] * ax[1] + _r[2] * ax[2], _r[3]); if (g > Math.PI) g -= 2 * Math.PI; if (g < -Math.PI) g += 2 * Math.PI; g = Math.max(0, Math.min(max, g)); const k = Math.sin(g / 2); mul(start[c], start[a], [ax[0] * k, ax[1] * k, ax[2] * k, Math.cos(g / 2)]); return g; });
    const pos = PARTS.map(([b]) => [T[b * 3], T[b * 3 + 1], T[b * 3 + 2]]), at = (a, b) => V((J[b * 3] - J[a * 3]) * s, (J[b * 3 + 1] - J[a * 3 + 1]) * s, (J[b * 3 + 2] - J[a * 3 + 2]) * s);
    for (const [a, c, piv] of HINGE) { const o = at(PARTS[a][0], piv); rot(_a, start[a], o.x, o.y, o.z); pos[c] = [pos[a][0] + _a[0], pos[a][1] + _a[1], pos[a][2] + _a[2]]; }
    PARTS.forEach(([bone, to, r, kg], i) => {
      const Q = start[i], b = W.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...pos[i]).setRotation({ x: Q[0], y: Q[1], z: Q[2], w: Q[3] }).setLinearDamping(.12).setAngularDamping(i < 2 ? 1.6 : 2.6).setCanSleep(true)); b.setAdditionalSolverIterations(3); let c;
      if (i === 0) c = R.ColliderDesc.capsule(.06 * s, r * s).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).setTranslation(0, .0, 0); else if (i === 1) { const h = (J[13] - J[7]) * s; c = R.ColliderDesc.capsule(Math.max(.03, h * .5 - .06), r * s).setTranslation(0, h * .42, .01); } else if (i === 2) c = R.ColliderDesc.ball(r * s).setTranslation(0, .10 * s, .012); else { const d = at(bone, to), l = Math.hypot(d.x, d.y, d.z), e = i === 4 || i === 6 ? .09 * s : i === 8 || i === 10 ? .05 * s : 0, h = (l + e) / 2, ux = d.x / l, uy = d.y / l, uz = d.z / l, w = 1 + uy, m = w < 1e-4 ? [1, 0, 0, 0] : [uz, 0, -ux, w], ml = Math.hypot(...m); c = R.ColliderDesc.capsule(Math.max(.02, h - r * s * .6), r * s).setRotation({ x: m[0] / ml, y: m[1] / ml, z: m[2] / ml, w: m[3] / ml }).setTranslation(ux * h, uy * h, uz * h); }
      W.createCollider(c.setMass(kg).setFriction(.85).setRestitution(.04).setCollisionGroups(group), b); const k = i === 1 || i === 2 ? 1.12 : i > 6 ? .82 : 1; b.setLinvel(V(v.x * k, v.y * (i > 6 ? .9 : 1), v.z * k), true); this.b.push(b);
    });
    // a blow above the middle tips them over; a little to the side as well, so no two falls are the same
    const tip = 1.5 * spin, r = (Math.random() - .5) * 2.4 * spin; for (let i = 0; i < 3; i++) this.b[i].setAngvel(V(v.z * tip * .3, r, -v.x * tip * .3), true);
    this.j = []; for (const [a, c, piv] of BALL) { const j = W.createImpulseJoint(R.JointData.spherical(at(PARTS[a][0], piv), at(PARTS[c][0], piv)), this.b[a], this.b[c], true); j.setContactsEnabled(false); this.j.push(j); }
    for (const [a, c, piv, ax, max] of HINGE) { const j = W.createImpulseJoint(R.JointData.revolute(at(PARTS[a][0], piv), V(0, 0, 0), V(...ax)), this.b[a], this.b[c], true); j.setContactsEnabled(false); j.setLimits(0, max); this.j.push(j); }
    phys.dolls.add(this); this.sync(0);
  }
  /** Before every physics step: joints that push back at the end of their reach, and muscles that are not quite limp. */
  step() {
    if (this.b[0].isSleeping()) return;
    for (const [a, c, , ax, mid, max, tw] of BALL) {
      const A = this.b[a], C = this.b[c], p = A.rotation(), q = C.rotation(); _q[0] = -p.x; _q[1] = -p.y; _q[2] = -p.z; _q[3] = p.w; mul(_r, _q, [q.x, q.y, q.z, q.w]); rot(_a, _r, ax[0], ax[1], ax[2]); const dot = _a[0] * mid[0] + _a[1] * mid[1] + _a[2] * mid[2], ang = Math.acos(Math.max(-1, Math.min(1, dot))), kg = PARTS[c][3], I = kg * (c < 3 ? .035 : .055); let x = 0, y = 0, z = 0;
      const cx = _a[1] * mid[2] - _a[2] * mid[1], cy = _a[2] * mid[0] - _a[0] * mid[2], cz = _a[0] * mid[1] - _a[1] * mid[0], l = Math.hypot(cx, cy, cz); if (l > 1e-4) { const k = (ang > max ? Math.min(.5, ang - max) * 14 : 0) + ang * .22; x = cx / l * k; y = cy / l * k; z = cz / l * k; }
      let t = 2 * Math.atan2(_r[0] * ax[0] + _r[1] * ax[1] + _r[2] * ax[2], _r[3]); if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; const o = Math.abs(t) > tw ? (t - Math.sign(t) * tw) * 9 : t * .1; x -= _a[0] * o; y -= _a[1] * o; z -= _a[2] * o;
      rot(_b, [p.x, p.y, p.z, p.w], x * I, y * I, z * I); const wa = A.angvel(), wc = C.angvel(), d = I * .06; _b[0] -= (wc.x - wa.x) * d; _b[1] -= (wc.y - wa.y) * d; _b[2] -= (wc.z - wa.z) * d; C.applyTorqueImpulse(V(_b[0], _b[1], _b[2]), false); A.applyTorqueImpulse(V(-_b[0], -_b[1], -_b[2]), false);
    }
  }
  /** After the physics: bones from bodies. */
  sync(dt) {
    this.age += dt; const q = this.q, T = this.T, p = this.p, J = p.J, s = p.s, R = this.b.map((b) => b.rotation()), M = _M;
    for (let i = 0; i < NB; i++) { const y = BY[i], a = R[y[0]], o = i * 4; if (y.length < 2) { q[o] = a.x; q[o + 1] = a.y; q[o + 2] = a.z; q[o + 3] = a.w; } else { const b = R[y[1]], k = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1, x = a.x + b.x * k, yy = a.y + b.y * k, z = a.z + b.z * k, w = a.w + b.w * k, l = 1 / Math.hypot(x, yy, z, w); q[o] = x * l; q[o + 1] = yy * l; q[o + 2] = z * l; q[o + 3] = w * l; } }
    const h = this.b[0].translation(); T[0] = h.x; T[1] = h.y; T[2] = h.z; for (let i = 0; i < NB; i++) {
      const o = i * 4, x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3], k = i * 9; M[k] = s * (1 - 2 * (y * y + z * z)); M[k + 1] = s * 2 * (x * y - w * z); M[k + 2] = s * 2 * (x * z + w * y); M[k + 3] = s * 2 * (x * y + w * z); M[k + 4] = s * (1 - 2 * (x * x + z * z)); M[k + 5] = s * 2 * (y * z - w * x); M[k + 6] = s * 2 * (x * z - w * y); M[k + 7] = s * 2 * (y * z + w * x); M[k + 8] = s * (1 - 2 * (x * x + y * y));
      if (i) { const u = PAR[i] * 9, v = PAR[i] * 3, t = i * 3, dx = J[t] - J[v], dy = J[t + 1] - J[v + 1], dz = J[t + 2] - J[v + 2]; T[t] = T[v] + M[u] * dx + M[u + 1] * dy + M[u + 2] * dz; T[t + 1] = T[v + 1] + M[u + 3] * dx + M[u + 4] * dy + M[u + 5] * dz; T[t + 2] = T[v + 2] + M[u + 6] * dx + M[u + 7] * dy + M[u + 8] * dz; }
    }
    this.x = T[0]; this.y = T[1]; this.z = T[2]; const lv = this.b[0].linvel(), cv = this.b[1].linvel(), v = Math.hypot(lv.x, lv.y, lv.z); this.jolt = Math.hypot(lv.x - (this.lx ?? lv.x), lv.y - (this.ly ?? lv.y), lv.z - (this.lz ?? lv.z)); this.lx = lv.x; this.ly = lv.y; this.lz = lv.z; this.v = v; this.still = v < .35 && Math.hypot(cv.x, cv.y, cv.z) < .5 ? this.still + dt : 0;
    if (p.vis !== false) p._write(M, T);
  }
  push(d, dv) { this.b.forEach((b, i) => { const k = PARTS[i][3] * dv * (i > 6 ? .8 : 1); b.applyImpulse(V(d.x * k, d.y * k, d.z * k), true); }); this.still = 0; }
  /** Lying on the back? and which way the head points (yaw of hips → head). */
  get up() { rot(_a, this.q, 0, 0, 1, B.chest * 4); return _a[1]; }
  get along() { const T = this.T; return Math.atan2(T[B.neck * 3] - T[0], T[B.neck * 3 + 2] - T[2]); }
  dispose() { this.phys.dolls.delete(this); for (const b of this.b) this.W.removeRigidBody(b); this.b.length = 0; }
}
