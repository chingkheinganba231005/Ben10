// The outline of a body, measured once from its own skin in the rest pose: how far the surface lies from the middle at
// every height and in every direction, for the trunk and both thighs. The arms are then kept outside it whatever the
// animation says: an elbow, forearm, palm or finger that would sink in is carried out to the surface by the shoulder and
// the elbow together, so a big belly or baggy trousers push the arms aside instead of swallowing them.
import * as THREE from 'three';

const TRUNK = ['hips', 'spine', 'chest', 'upperChest'], NY = 14, NA = 24, TAU = Math.PI * 2;
const V = () => new THREE.Vector3(), Q4 = () => new THREE.Quaternion(), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const _v = V(), _q = Q4(), _I = Q4(), _a = V(), _b = V(), _r = Q4(), _n = V(), _l = V(), _l2 = V(), _o = Q4();

/** One part as a radius over height x angle around a middle line that may lean (a belly sits in front of the spine). */
class Shell {
  constructor(pts, y0, y1) {
    this.y0 = y0; this.h = (y1 - y0) / (NY - 1); this.cx = new Float32Array(NY); this.cz = new Float32Array(NY); this.r = new Float32Array(NY * NA); this.ok = true;
    const rows = Array.from({ length: NY }, () => []); for (const p of pts) { const y = Math.round((p.y - y0) / this.h); if (y >= 0 && y < NY) rows[y].push(p); }
    const mid = (a, k) => { const s = a.map((p) => p[k]).sort((x, y) => x - y); return (s[Math.floor(s.length * 0.03)] + s[Math.min(s.length - 1, Math.floor(s.length * 0.97))]) / 2; };
    let last = null; rows.forEach((a, y) => { if (a.length > 5) { last = [mid(a, 'x'), mid(a, 'z')]; } if (last) { this.cx[y] = last[0]; this.cz[y] = last[1]; } }); if (!last) { this.ok = false; return; }
    for (let y = NY - 1, f = null; y >= 0; y--) if (rows[y].length > 5) f = [this.cx[y], this.cz[y]]; else if (f && !rows.slice(0, y).some((a) => a.length > 5)) { this.cx[y] = f[0]; this.cz[y] = f[1]; }
    const bins = Array.from({ length: NY * NA }, () => []);
    rows.forEach((a, y) => { for (const p of a) { const x = p.x - this.cx[y], z = p.z - this.cz[y], i = Math.floor(((Math.atan2(x, z) + TAU) % TAU) / TAU * NA + 0.5) % NA; bins[y * NA + i].push(Math.hypot(x, z)); } });
    bins.forEach((a, i) => { a.sort((x, y) => x - y); this.r[i] = a.length ? a[Math.floor((a.length - 1) * 0.8)] : 0; });
    for (let y = 0; y < NY; y++) { // holes in the measurement: from the neighbours around, then from the row below
      const R = this.r.subarray(y * NA, y * NA + NA); if (!R.some((x) => x > 0)) { if (y) R.set(this.r.subarray((y - 1) * NA, y * NA)); continue; }
      for (let i = 0; i < NA; i++) if (!R[i]) { let a = 1, b = 1; while (!R[(i - a + NA) % NA] && a < NA) a++; while (!(bins[y * NA + (i + b) % NA].length) && b < NA) b++; R[i] = (R[(i - a + NA) % NA] * b + (R[(i + b) % NA] || R[(i - a + NA) % NA]) * a) / (a + b); }
    }
    const S = this.r.slice(); for (let y = 0; y < NY; y++) for (let i = 0; i < NA; i++) this.r[y * NA + i] = Math.max(S[y * NA + i] * 0.94, S[y * NA + i] * 0.5 + 0.25 * (S[y * NA + (i + 1) % NA] + S[y * NA + (i + NA - 1) % NA]));
  }
  radius(fy, a) { // bilinear
    const y = clamp(fy, 0, NY - 1.001), i = Math.floor(y), k = y - i, x = ((a + TAU) % TAU) / TAU * NA, j = Math.floor(x) % NA, m = x - Math.floor(x), j1 = (j + 1) % NA, R = this.r;
    return (R[i * NA + j] * (1 - m) + R[i * NA + j1] * m) * (1 - k) + (R[(i + 1) * NA + j] * (1 - m) + R[(i + 1) * NA + j1] * m) * k;
  }
  /** Depth of a ball (centre p, radius rad) under the surface; the way out goes into n. */
  depth(p, rad, n) {
    const fy = (p.y - this.y0) / this.h; if (fy < -0.9 || fy > NY - 0.1) return 0; const y = clamp(fy, 0, NY - 1.001), i = Math.floor(y), k = y - i;
    const x = p.x - (this.cx[i] * (1 - k) + this.cx[i + 1] * k), z = p.z - (this.cz[i] * (1 - k) + this.cz[i + 1] * k), d = Math.hypot(x, z), a = d > 1e-5 ? Math.atan2(x, z) : (this.side || 1) * Math.PI / 2, R = this.radius(y, a);
    let e = R + rad - d; if (e <= 0) return 0; const da = 0.22, dr = (this.radius(y, a + da) - this.radius(y, a - da)) / (2 * da), t = clamp(-dr / Math.max(R, 1e-4), -1.2, 1.2); // the surface's own normal, not straight away from the middle
    const s = Math.sin(a), c = Math.cos(a), l = Math.hypot(1, t); n.set((s + t * c) / l, 0, (c - t * s) / l); e /= l; return fy < 0 ? e * (1 + fy / 0.9) : fy > NY - 1 ? e * (1 - (fy - NY + 1) / 0.9) : e;
  }
}

export class BodyMap {
  constructor(ch) {
    this.ch = ch; const rest = ch.rest, h = ch.vrm.humanoid; this.rest0 = {}; this.f = {}; this.ready = false;
    let p = rest.hips.clone(); this.rest0.hips = p.clone(); this.bones = ['hips']; for (const b of TRUNK.slice(1)) if (ch.bones[b] && rest[b]) { p = p.clone().add(rest[b]); this.rest0[b] = p; this.bones.push(b); }
    const neck = p.clone().add(rest.neck || _v.set(0, 0, 0)); for (const s of ['left', 'right']) if (rest[s + 'UpperLeg']) this.rest0[s + 'UpperLeg'] = rest.hips.clone().add(rest[s + 'UpperLeg']);
    for (const b of [...this.bones, 'leftUpperLeg', 'rightUpperLeg']) this.f[b] = { P: V(), Q: Q4(), Qi: Q4() };
    // skin of each part in the rest pose
    const part = new Map(), own = (b, k) => { const n = h.getRawBoneNode(b); if (n) part.set(n, k); }; TRUNK.forEach((b) => own(b, 'trunk')); own('leftUpperLeg', 'leftUpperLeg'); own('rightUpperLeg', 'rightUpperLeg'); own('leftHand', 'hand'); own('leftLowerArm', 'fore'); own('leftUpperArm', 'arm'); own('leftLowerLeg', 'shin'); own('leftFoot', 'shin'); own('head', 'head');
    ch.vrm.scene.traverse((o) => { const m = /^(left|right)UpperLegHalf$/.exec(o.name); if (m) part.set(o, m[1] + 'UpperLeg'); if (o.name === 'leftLowerArmTwist') part.set(o, 'fore'); });
    const pts = { head: [], trunk: [], leftUpperLeg: [], rightUpperLeg: [], hand: [], fore: [], arm: [], shin: [] }, v = V(), inv = new THREE.Matrix4(); ch.vrm.scene.updateMatrixWorld(true); inv.copy(ch.vrm.scene.matrixWorld).invert();
    ch.vrm.scene.traverse((m) => {
      if (!m.isSkinnedMesh) return; const kind = m.skeleton.bones.map((b) => part.get(b)); if (!kind.some(Boolean)) return; const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = g.attributes.position.count, step = Math.max(1, Math.round(n / 14000));
      for (let i = 0; i < n; i += step) { let k = null, w = 0; for (let c = 0; c < 4; c++) { const x = kind[si.getComponent(i, c)], u = sw.getComponent(i, c); if (x && u > w) { w = u; k = x; } } if (!k) continue; w = 0; for (let c = 0; c < 4; c++) if (kind[si.getComponent(i, c)] === k) w += sw.getComponent(i, c); if (w < 0.55) continue; m.getVertexPosition(i, v); m.localToWorld(v).applyMatrix4(inv); pts[k].push(v.clone()); }
    });
    const lo = (a) => a.reduce((m, q) => Math.min(m, q.y), 1e9); if (pts.trunk.length < 60) return;
    this.trunk = new Shell(pts.trunk, lo(pts.trunk), neck.y); this.mid = this.bones.map((b, i) => { const a = this.rest0[b].y, n = this.bones[i + 1]; return i === 0 ? a : (a + (n ? this.rest0[n].y : neck.y)) / 2; });
    this.legs = {}; for (const s of ['left', 'right']) { const a = pts[s + 'UpperLeg'], o = this.rest0[s + 'UpperLeg']; if (a.length < 40 || !o) continue; const S = new Shell(a, lo(a), Math.max(o.y, lo(a) + 0.01)); S.side = Math.sign(o.x) || 1; if (S.ok) this.legs[s] = S; }
    if (rest.neck && rest.head) { // the head with its hair: no hand goes through it on the way to a stretch or a wave
      this.rest0.neck = neck.clone(); this.rest0.head = neck.clone().add(rest.head); for (const b of ['neck', 'head']) this.f[b] = { P: V(), Q: Q4(), Qi: Q4() };
      const a = pts.head; if (a.length > 60) { a.sort((x, y) => x.y - y.y); const lo = a[Math.floor(a.length * 0.02)].y, hi = a[Math.floor(a.length * 0.985)].y, S = new Shell(a, lo, hi); if (S.ok) this.head = S; }
    }
    // the limbs' own thickness
    const thick = (a, A, B, d) => { if (a.length < 12) return d; const ab = _b.copy(B).sub(A).clone(), L = ab.lengthSq(), o = []; for (const q of a) { const t = _v.copy(q).sub(A).dot(ab) / L; if (t > 0.2 && t < 0.85) o.push(_v.addScaledVector(ab, -t).length()); } if (o.length < 6) return d; o.sort((x, y) => x - y); return o[Math.floor(o.length * 0.6)]; };
    const top = this.bones[this.bones.length - 1], A = this.rest0[top].clone().add(rest.leftShoulder || _v.set(0, 0, 0)).add(rest.leftUpperArm), B = A.clone().add(rest.leftLowerArm), C = B.clone().add(rest.leftHand), k = ch.cfg.height / ch.scale;
    this.rArm = thick(pts.arm, A, B, 0.03 * k); this.rFore = thick(pts.fore, B, C, 0.022 * k); const ys = pts.hand.map((q) => Math.abs(q.y - C.y)).sort((x, y) => x - y); this.rHand = clamp(ys.length > 10 ? ys[Math.floor(ys.length * 0.7)] : 0.016 * k, 0.008 * k, 0.03 * k);
    { const up = this.rest0.leftUpperLeg, x = up.x + (rest.leftLowerLeg?.x || 0) + (rest.leftFoot?.x || 0) * 0.5, top = up.y + (rest.leftLowerLeg?.y || 0) * 1.25, w = pts.shin.filter((q) => q.y < top).map((q) => (x - q.x) * (Math.sign(up.x) || 1)).sort((a, b) => a - b); this.shin = w.length > 30 ? Math.max(0, w[Math.floor(w.length * 0.9)]) : 0; } // from the middle of the lower leg to its inner side
    this.pad = 0.004 * k; this.T = {}; for (const s of ['left', 'right']) this.T[s] = { S: V(), PQ: Q4(), U: Q4(), L: Q4(), H: Q4(), E: V(), W: V(), pt: V(), nq: Q4(), dU: Q4(), dL: Q4(), dH: Q4() }; this.age = 9;
    this.ready = this.trunk.ok; this._d = V(); this._p = V(); this._c = V();
  }

  /** World (model space) frames of the trunk and thighs for this pose. */
  frames(out, hipsPos) {
    const R = this.ch.rig, rest = this.ch.rest, get = (b, dst) => { const i = R.index.get(b); if (i === undefined || !R.present[i]) return dst.identity(); const j = i * 4; return dst.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]); }; this.get = get;
    let F = this.f.hips; F.P.copy(hipsPos); get('hips', F.Q); let P = F; for (const b of this.bones.slice(1)) { F = this.f[b]; F.P.copy(rest[b]).applyQuaternion(P.Q).add(P.P); F.Q.copy(P.Q).multiply(get(b, _q)); P = F; }
    for (const s of ['left', 'right']) { const b = s + 'UpperLeg'; if (!rest[b]) continue; F = this.f[b]; F.P.copy(rest[b]).applyQuaternion(this.f.hips.Q).add(this.f.hips.P); F.Q.copy(this.f.hips.Q).multiply(get(b, _q)); }
    this.topF = P; if (this.head) for (const b of ['neck', 'head']) { F = this.f[b]; F.P.copy(rest[b]).applyQuaternion(P.Q).add(P.P); F.Q.copy(P.Q).multiply(get(b, _q)); P = F; }
    for (const b in this.f) this.f[b].Qi.copy(this.f[b].Q).invert();
  }

  /** How far a ball at p sinks into trunk or thighs; adds the way out (model space) to `to`. */
  push(p, rad, to, thigh = 1) {
    const M = this.mid, B = this.bones, W = (this._w ||= new Float32Array(B.length)), c = this._c, d = this._d; let y = null, sum = 0;
    for (let pass = 0; pass < 2; pass++) { // the point in the rest pose, by the parts of the spine nearest to it
      if (y === null) { const f = this.f[B[1] || B[0]]; y = _l.copy(p).sub(f.P).applyQuaternion(f.Qi).y + this.rest0[B[1] || B[0]].y; }
      for (let i = 0; i < B.length; i++) W[i] = 0; let i = 0; while (i < M.length - 1 && y > M[i + 1]) i++; if (y <= M[0]) W[0] = 1; else if (i >= M.length - 1) W[M.length - 1] = 1; else { const t = (y - M[i]) / (M[i + 1] - M[i]); W[i] = 1 - t; W[i + 1] = t; }
      c.set(0, 0, 0); for (let n = 0; n < B.length; n++) if (W[n] > 0) { const f = this.f[B[n]]; c.addScaledVector(_l.copy(p).sub(f.P).applyQuaternion(f.Qi).add(this.rest0[B[n]]), W[n]); } y = c.y;
    }
    const e = this.trunk.depth(c, rad + this.pad, d); if (e > 0) { _n.set(0, 0, 0); for (let n = 0; n < B.length; n++) if (W[n] > 0) _n.addScaledVector(_l.copy(d).applyQuaternion(this.f[B[n]].Q), W[n]); _n.normalize(); to.addScaledVector(_n, e); sum += e; }
    if (this.head) { const f = this.f.head; c.copy(p).sub(f.P).applyQuaternion(f.Qi).add(this.rest0.head); const k = this.head.depth(c, rad + this.pad, d); if (k > 0) { to.addScaledVector(d.applyQuaternion(f.Q), k); sum += k; } }
    if (thigh > 0) for (const s in this.legs) {
      const f = this.f[s + 'UpperLeg']; c.copy(p).sub(f.P).applyQuaternion(f.Qi).add(this.rest0[s + 'UpperLeg']); const k = this.legs[s].depth(c, rad + this.pad, d); if (k <= 0) continue; d.applyQuaternion(f.Q);
      const up = clamp((_l.set(0, 1, 0).applyQuaternion(f.Q).y - 0.65) / 0.3, 0, 1); d.z *= 1 - 0.6 * up; d.y *= 1 - 0.8 * up; if (Math.abs(d.x) < 0.25 && up > 0) d.x += this.legs[s].side * 0.4 * up; d.normalize(); // a swinging leg pushes a hand aside, not ahead of it
      to.addScaledVector(d, k * thigh); sum += k * thigh;
    }
    return sum;
  }

  /** Turn a (world, about pivot) so that `from` goes towards `from + v`. */
  static turn(from, pivot, v, share, dst, max = 0.5) { _a.copy(from).sub(pivot); const l = _a.length(); if (l < 1e-5) return dst.identity(); _b.copy(_a).addScaledVector(v, share).normalize(); _a.divideScalar(l); dst.setFromUnitVectors(_a, _b); const g = 2 * Math.acos(Math.min(1, Math.abs(dst.w))); if (g > max) dst.slerp(_I, 1 - max / g); return dst; }

  /** Carry both arms out of the body; floorY: nothing below this height (a table top). `free`: arms set by IK keep their hand. */
  clear(out, hipsPos, dt = 1, floorY = null, thigh = 1) {
    if (!this.ready) return; if (dt > 0.2) this.age = 9; const ch = this.ch, R = ch.rig, rest = ch.rest; this.frames(out, hipsPos); const get = this.get, v = this._p;
    for (const s of ['left', 'right']) {
      const sh = s + 'Shoulder', ua = s + 'UpperArm', la = s + 'LowerArm', hd = s + 'Hand'; if (!ch.bones[ua] || !ch.bones[la] || !ch.bones[hd]) continue; const T = this.T[s], fg = rest[s + 'MiddleProximal'], fi = rest[s + 'MiddleIntermediate'], fd = rest[s + 'MiddleDistal'];
      T.PQ.copy(this.topF.Q); T.S.copy(this.topF.P); if (ch.bones[sh]) { T.S.add(_v.copy(rest[sh]).applyQuaternion(T.PQ)); T.PQ.multiply(get(sh, _q)); } T.S.add(_v.copy(rest[ua]).applyQuaternion(T.PQ));
      T.U.copy(T.PQ).multiply(get(ua, _q)); T.L.copy(T.U).multiply(get(la, _q)); T.H.copy(T.L).multiply(get(hd, _q)); let touched = false; const fq = fg && ch.bones[s + 'MiddleProximal'] ? get(s + 'MiddleProximal', (T.F ||= Q4())) : null, fr = fq && fd ? (T.G ||= Q4()).copy(fq).multiply(get(s + 'MiddleIntermediate', _q)) : null;
      const at = () => { T.E.copy(rest[la]).applyQuaternion(T.U).add(T.S); T.W.copy(rest[hd]).applyQuaternion(T.L).add(T.E); };
      const swing = (p, rad, su, sl, th) => { // su, sl: share carried by the shoulder and by the elbow
        v.set(0, 0, 0); let e = this.push(p, rad, v, th); if (floorY != null && p.y < floorY + rad) { v.y += floorY + rad - p.y; e += floorY + rad - p.y; } if (e < 1e-5) return; touched = true;
        T.pt.copy(p); BodyMap.turn(T.pt, T.S, v, su, _r); T.U.premultiply(_r); T.L.premultiply(_r); T.H.premultiply(_r); if (sl > 0) { T.pt.sub(T.S).applyQuaternion(_r).add(T.S); at(); BodyMap.turn(T.pt, T.E, v, sl, _r); T.L.premultiply(_r); T.H.premultiply(_r); } at();
      };
      at(); for (let it = 0; it < 3; it++) {
        const was = touched; touched = false; swing(_v.copy(T.E), this.rArm * 0.9, 1, 0, 0);
        swing(_v.copy(T.E).lerp(T.W, 0.55), this.rFore, 0.65, 0.35, thigh * 0.8); swing(_v.copy(T.W), this.rFore * 0.8, 0.5, 0.5, thigh);
        if (fg) { swing(_v.copy(fg).multiplyScalar(0.75).applyQuaternion(T.H).add(T.W), this.rHand, 0.5, 0.5, thigh); if (fi && fq) swing(_v.copy(fi).applyQuaternion(fq).add(fg).applyQuaternion(T.H).add(T.W), this.rHand * 0.8, 0.5, 0.5, thigh); if (fr) swing(_v.copy(fd).multiplyScalar(1.6).applyQuaternion(fr).add(_l2.copy(fi).applyQuaternion(fq)).add(fg).applyQuaternion(T.H).add(T.W), this.rHand * 0.6, 0.5, 0.5, thigh); }
        if (!touched) { touched = was; break; }
      }
      // what was changed, eased over a few frames so an arm meeting the body settles against it instead of jolting
      const m = this.age > 1 ? 1 : 1 - Math.exp(-dt * 34), fix = (b, par, q, d) => { const i = R.index.get(b), j = i * 4; _o.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]); T.nq.copy(par).invert().multiply(q); _q.copy(T.nq).multiply(_o.invert()); d.slerp(_q, m); if (Math.abs(d.w) > 0.999999) return; _o.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]).premultiply(d); out.q[j] = _o.x; out.q[j + 1] = _o.y; out.q[j + 2] = _o.z; out.q[j + 3] = _o.w; };
      fix(ua, T.PQ, T.U, T.dU); fix(la, T.U, T.L, T.dL); fix(hd, T.L, T.H, T.dH);
    }
    this.age = 0;
  }
}
