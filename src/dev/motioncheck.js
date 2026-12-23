// Measures a moving character against what a human body does, so mistakes show up as numbers instead of being spotted
// by eye: feet sliding or sinking, knees and elbows bending the wrong way, wrists past their range, arms inside the
// body or held far off it, wide stances, a head carried in front of the shoulders, a body out of balance, sudden pops.
import * as THREE from 'three';

const D = 180 / Math.PI, V = () => new THREE.Vector3(), Qn = () => new THREE.Quaternion();
const ang = (a, b) => Math.acos(Math.min(1, Math.max(-1, a.dot(b) / ((a.length() * b.length()) || 1)))) * D;
// share of body weight and where along the segment it sits (Winter's anthropometric tables)
const MASS = [['leftUpperArm', 'leftLowerArm', 0.028, 0.436], ['rightUpperArm', 'rightLowerArm', 0.028, 0.436], ['leftLowerArm', 'leftHand', 0.022, 0.682], ['rightLowerArm', 'rightHand', 0.022, 0.682], ['leftUpperLeg', 'leftLowerLeg', 0.1, 0.433], ['rightUpperLeg', 'rightLowerLeg', 0.1, 0.433], ['leftLowerLeg', 'leftFoot', 0.061, 0.606], ['rightLowerLeg', 'rightFoot', 0.061, 0.606], ['hips', 'neck', 0.497, 0.5], ['neck', 'head', 0.081, 1.0]];

/**
 * Limbs through the body, tested on the real mesh: every trunk, head and leg part gets a radius map (height x angle
 * around its bone) measured in the rest pose; points of the arms, hands, shins and feet are then looked up in it.
 */
class BodyTest {
  constructor(c) {
    this.c = c; const h = c.vrm.humanoid, raw = (b) => h.getRawBoneNode(b); h.resetNormalizedPose(); h.update(); c.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(c.root.matrixWorld).invert(), P = (b) => { const n = raw(b); return n ? n.getWorldPosition(V()).applyMatrix4(inv) : null; };
    this.solid = {}; this.points = []; const v = V(), K = c.cfg.height, owner = new Map();
    const trunk = ['hips', 'spine', 'chest', 'upperChest', 'head', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'].filter(raw), limb = [];
    for (const s of ['left', 'right']) for (const b of ['UpperArm', 'LowerArm', 'Hand', 'LowerLeg', 'Foot', 'Toes']) if (raw(s + b)) limb.push(s + b);
    for (const s of ['left', 'right']) for (const f of ['Index', 'Middle', 'Ring', 'Little', 'Thumb']) for (const j of ['Metacarpal', 'Proximal', 'Intermediate', 'Distal']) if (raw(s + f + j)) owner.set(raw(s + f + j), s + 'Hand');
    for (const b of [...trunk, ...limb]) owner.set(raw(b), b);
    for (const b of trunk) this.solid[b] = { rest: new THREE.Matrix4().copy(inv).multiply(raw(b).matrixWorld), node: raw(b), o: P(b), y0: 1e9, y1: -1e9, pts: [] };
    const elbow = { left: P('leftLowerArm'), right: P('rightLowerArm') }, sh = { left: P('leftUpperArm'), right: P('rightUpperArm') };
    c.vrm.scene.traverse((m) => {
      if (!m.isSkinnedMesh || !m.visible) return; const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = g.attributes.position.count, names = m.skeleton.bones.map((b) => owner.get(b)); const step = Math.max(1, Math.floor(n / 26000)), cnt = {};
      for (let i = 0; i < n; i += step) {
        let best = 0, w = -1; const sum = {}; for (let k = 0; k < 4; k++) { const b = names[si.getComponent(i, k)], x = sw.getComponent(i, k); if (!b || !x) continue; sum[b] = (sum[b] || 0) + x; if (sum[b] > w) { w = sum[b]; best = b; } }
        if (w < 0.6) continue; m.getVertexPosition(i, v); m.localToWorld(v).applyMatrix4(inv); const S = this.solid[best]; if (S) { S.pts.push(v.clone()); S.y0 = Math.min(S.y0, v.y); S.y1 = Math.max(S.y1, v.y); }
        if (limb.includes(best)) { const s = best.startsWith('left') ? 'left' : 'right'; if (best.endsWith('UpperArm') && v.distanceTo(sh[s]) < 0.55 * elbow[s].distanceTo(sh[s])) continue; if (best.endsWith('LowerLeg') && v.y > P(best).y * 0.9) continue; cnt[best] = (cnt[best] || 0) + 1; this.points.push({ part: best, m, i, k: cnt[best] }); }
      }
    });
    const keep = {}; for (const q of this.points) keep[q.part] = (keep[q.part] || 0) + 1; const seen = {}; this.points = this.points.filter((q) => { const every = Math.max(1, Math.floor(keep[q.part] / 60)); seen[q.part] = (seen[q.part] || 0) + 1; return seen[q.part] % every === 0; });
    const NY = 10, NA = 20; for (const b in this.solid) { const S = this.solid[b], H = S.y1 - S.y0 || 1; S.ny = NY; S.r = new Float32Array(NY * NA); S.cx = S.cz = 0; if (S.pts.length < 60) { delete this.solid[b]; continue; } // centre of the part, not the bone (a belly sits in front of the spine)
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const q of S.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); } S.cx = (x0 + x1) / 2; S.cz = (z0 + z1) / 2; const bins = Array.from({ length: NY * NA }, () => []);
      for (const q of S.pts) { const y = Math.min(NY - 1, Math.floor((q.y - S.y0) / H * NY)), a = Math.floor(((Math.atan2(q.x - S.cx, q.z - S.cz) + Math.PI) / (2 * Math.PI)) * NA) % NA; bins[y * NA + a].push(Math.hypot(q.x - S.cx, q.z - S.cz)); }
      bins.forEach((a, i) => { a.sort((x, y) => x - y); S.r[i] = a.length > 2 ? a[Math.floor(a.length * 0.6)] : 0; }); S.pts = null; S.inv = new THREE.Matrix4(); }
    this.NA = NA; this.K = K; this.worst = {}; this.hits = 0; this.n = 0;
    for (const pt of this.points) { pt.m.getVertexPosition(pt.i, v); pt.m.localToWorld(v).applyMatrix4(inv); pt.own = {}; for (const b in this.solid) { const S = this.solid[b]; if (!BodyTest.pair(pt.part, b) || v.y < S.y0 || v.y > S.y1) continue; pt.own[b] = Math.max(0, this.depthOf(S, v)); } } // overlap that is part of the model (baggy trousers)
  }
  static pair(part, solid) { // which limb is tested against which part
    const s = part.startsWith('left') ? 'left' : 'right', o = s === 'left' ? 'right' : 'left'; if (/Arm|Hand/.test(part)) return !(solid === 'head' && /UpperArm/.test(part)) && !/LowerLeg/.test(solid); return solid === o + 'LowerLeg' || (solid === o + 'UpperLeg' && /LowerLeg/.test(part));
  }
  depthOf(S, q) { const NA = this.NA, y = Math.min(S.ny - 1, Math.floor((q.y - S.y0) / (S.y1 - S.y0) * S.ny)), a = Math.floor(((Math.atan2(q.x - S.cx, q.z - S.cz) + Math.PI) / (2 * Math.PI)) * NA) % NA; return S.r[y * NA + a] - Math.hypot(q.x - S.cx, q.z - S.cz); }
  frame(t) {
    const v = V(), q = V(); for (const b in this.solid) { const S = this.solid[b]; S.inv.copy(S.node.matrixWorld).invert().premultiply(S.rest); } let any = false; this.n++;
    for (const pt of this.points) {
      pt.m.getVertexPosition(pt.i, v); pt.m.localToWorld(v);
      for (const b in this.solid) {
        if (!BodyTest.pair(pt.part, b)) continue; const S = this.solid[b]; q.copy(v).applyMatrix4(S.inv); if (q.y < S.y0 || q.y > S.y1) continue;
        const d = this.depthOf(S, q) - (pt.own[b] || 0); if (d > 0.006 * this.K) { any = true; const k = pt.part + '>' + b, w = this.worst[k]; if (!w || d > w[0]) this.worst[k] = [d, t, (w?.[2] || 0) + 1]; else w[2]++; }
      }
    }
    if (any) this.hits++;
  }
  report() { return { frames_touching: +(this.hits / Math.max(1, this.n) * 100).toFixed(0) + '%', worst: Object.entries(this.worst).sort((a, b) => b[1][0] - a[1][0]).slice(0, 6).map(([k, w]) => `${k} ${(w[0] * 100).toFixed(1)}cm@${w[1].toFixed(2)}s`) }; }
}

export class MotionCheck {
  constructor(c) {
    this.c = c; this.k = c.cfg.height; this.f = []; this.prev = null; this.events = []; this.body = (c._bodyTest ||= new BodyTest(c)); this.body.worst = {}; this.body.hits = this.body.n = 0; this.tick = 0;
    c.root.updateMatrixWorld(true);
    const P = (b) => c.bones[b] && c.bones[b].getWorldPosition(V()), y0 = c.root.position.y;
    // the sole: how far below the ankle and the toe joint the ground is when standing at rest
    this.rest = {}; let h = c.rest.hips.y; for (const s of ['left', 'right']) { const a = h + c.rest[s + 'UpperLeg'].y + c.rest[s + 'LowerLeg'].y + c.rest[s + 'Foot'].y; this.rest[s] = { ankle: a * c.scale, toe: (a + (c.rest[s + 'Toes']?.y || 0)) * c.scale }; }
    this.hipW = Math.abs(c.rest.leftUpperLeg.x - c.rest.rightUpperLeg.x) * c.scale; void P; void y0;
  }
  pos(b) { return this.c.bones[b] ? this.c.bones[b].getWorldPosition(V()) : null; }
  frame(dt, t, player) {
    const c = this.c, p = {}, yaw = c.root.rotation.y, fwd = V().set(Math.sin(yaw), 0, Math.cos(yaw)), left = V().set(Math.cos(yaw), 0, -Math.sin(yaw)), g = c.root.position.y;
    for (const b of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes']) p[b] = this.pos(b);
    const r = { t, dt, p, speed: player.vel.length(), grounded: player.grounded, yawRate: player.yawRate };
    for (const s of ['left', 'right']) {
      const sg = s === 'left' ? 1 : -1, ua = V().subVectors(p[s + 'LowerArm'], p[s + 'UpperArm']), fa = V().subVectors(p[s + 'Hand'], p[s + 'LowerArm']), ul = V().subVectors(p[s + 'LowerLeg'], p[s + 'UpperLeg']), ll = V().subVectors(p[s + 'Foot'], p[s + 'LowerLeg']);
      const hq = c.bones[s + 'Hand'].quaternion, hx = V().set(sg, 0, 0).applyQuaternion(hq);
      r[s] = {
        abd: Math.atan2(ua.dot(left) * sg, -ua.y) * D, flex: Math.atan2(ua.dot(fwd), -ua.y) * D, elbow: ang(ua, fa), wrist: Math.acos(Math.min(1, Math.max(-1, hx.x * sg))) * D,
        knee: ang(ul, ll) * (V().crossVectors(ul, ll).dot(left) >= 0 ? 1 : -1), hipAbd: Math.atan2(ul.dot(left) * sg, -ul.y) * D,
        ankleY: p[s + 'Foot'].y - g - this.rest[s].ankle, toeY: p[s + 'Toes'].y - g - this.rest[s].toe,
        handOut: V().subVectors(p[s + 'Hand'], p.hips).dot(left) * sg, handFwd: V().subVectors(p[s + 'Hand'], p.hips).dot(fwd), handY: p[s + 'Hand'].y - g,
      };
    }
    const up = V().subVectors(p.neck, p.hips); r.lean = Math.atan2(up.dot(fwd), up.y) * D; r.side = Math.atan2(up.dot(left), up.y) * D;
    const hc = V().copy(c.headCenter || V().set(0, 0.1 / c.scale, 0)).multiplyScalar(c.scale).applyQuaternion(c.bones.head.getWorldQuaternion(Qn())).add(p.head);
    r.headFwd = V().subVectors(hc, p.neck).dot(fwd); r.hipsY = p.hips.y - g;
    const com = V(); let m = 0; for (const [a, b, w, k] of MASS) { com.addScaledVector(V().lerpVectors(p[a], p[b], k), w); m += w; } com.multiplyScalar(1 / m); r.com = com;
    r.stance = V().subVectors(p.leftFoot, p.rightFoot).dot(left); r.split = V().subVectors(p.leftFoot, p.rightFoot).dot(fwd);
    r.q = {}; for (const b of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'rightUpperLeg', 'rightLowerLeg']) if (c.bones[b]) r.q[b] = c.bones[b].getWorldQuaternion(Qn());
    this.f.push(r); if (this.tick++ % 4 === 0) this.body.frame(t);
  }
  report() {
    const F = this.f, K = this.k, out = {}, f1 = (x) => +x.toFixed(1), f2 = (x) => +x.toFixed(2), pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
    // feet: while a sole is on the ground it must not travel; cm of slide per second of contact, and the worst planted step
    let slide = 0, contact = 0, worst = [0, 0], sink = 0, float = 0;
    for (const s of ['left', 'right']) {
      let run = 0;
      for (let i = 1; i < F.length; i++) {
        const a = F[i - 1], b = F[i]; if (!b.grounded) { run = 0; continue; }
        const on = (i) => F[i] && F[i].grounded && F[i][s].toeY < 0.006 * K; // the ball of the foot really on the ground, and not just touching down or leaving
        if (on(i - 3) && on(i - 1) && on(i) && on(i + 2)) { const d = Math.hypot(b.p[s + 'Toes'].x - a.p[s + 'Toes'].x, b.p[s + 'Toes'].z - a.p[s + 'Toes'].z); slide += d; contact += b.dt; run += d; if (run > worst[0]) worst = [run, b.t]; } else run = 0;
        sink = Math.min(sink, b[s].toeY, b[s].ankleY);
      }
    }
    for (const b of F) if (b.grounded) float = Math.max(float, Math.min(b.left.toeY, b.left.ankleY, b.right.toeY, b.right.ankleY));
    out.feet = { slide_cm_per_s: f1(slide / Math.max(contact, 1e-3) * 100), worst_step_cm: f1(worst[0] * 100), at: f2(worst[1]), sink_cm: f1(sink * 100), float_cm: f1(float * 100) };
    const both = (k) => F.flatMap((r) => [r.left[k], r.right[k]]), rng = (a) => [f1(Math.min(...a)), f1(pct(a, 0.5)), f1(Math.max(...a))];
    out.arms = { away_from_body_deg: rng(both('abd')), swing_deg: rng(both('flex')), elbow_deg: rng(both('elbow')), wrist_deg: rng(both('wrist')) };
    out.legs = { knee_deg: rng(both('knee')), hip_out_deg: rng(both('hipAbd')), stance_in_hipwidths: rng(F.map((r) => r.stance / this.hipW)), split_cm: rng(F.map((r) => r.split * 100)) };
    out.body = { lean_deg: rng(F.map((r) => r.lean)), side_deg: rng(F.map((r) => r.side)), head_forward_cm: rng(F.map((r) => r.headFwd * 100)), hips_bob_cm: f1((Math.max(...F.map((r) => r.hipsY)) - Math.min(...F.map((r) => r.hipsY))) * 100) };
    // pops: a joint whose turning speed jumps between two frames far more than a person's could
    const acc = {}; let pops = [];
    for (let i = 2; i < F.length; i++) for (const b in F[i].q) {
      const w1 = 2 * Math.acos(Math.min(1, Math.abs(F[i].q[b].dot(F[i - 1].q[b])))) / F[i].dt, w0 = 2 * Math.acos(Math.min(1, Math.abs(F[i - 1].q[b].dot(F[i - 2].q[b])))) / F[i - 1].dt, a = Math.abs(w1 - w0) / F[i].dt * D;
      (acc[b] ||= []).push(a); if (a > 22000) pops.push([f2(F[i].t), b, Math.round(a / 1000)]);
    }
    pops.sort((a, b) => b[2] - a[2]); out.pops = { count: pops.length, worst: pops.slice(0, 6).map((x) => `${x[1]}@${x[0]}s ${x[2]}k`) };
    out.balance = (() => { // standing still: is the centre of mass over the feet?
      const st = F.filter((r) => r.speed < 0.05 && r.grounded); if (!st.length) return null; const off = st.map((r) => { const m = V().addVectors(r.p.leftFoot, r.p.rightFoot).add(r.p.leftToes).add(r.p.rightToes).multiplyScalar(0.25); return Math.hypot(r.com.x - m.x, r.com.z - m.z) * 100; }); return { com_off_feet_cm: rng(off) };
    })();
    out.through_body = this.body.report();
    return out;
  }
}
