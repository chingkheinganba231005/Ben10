// Movement engine for any humanoid body.
//
//   MoveSet   a performer's continuous takes (standing, starting, walking, running, turning, stopping), stored relative to
//             a smoothed path on the ground and normalised by hip height (tools/anim/build_moves.py)
//   Mover     picks, several times a second, the moment of those takes that best continues the current pose and best
//             fits where the body is heading, and plays on from there. Changes keep every joint's momentum (inertialised
//             transitions) instead of cross-fading, and the stride is fitted to the real speed over the ground.
//   Feet      planted feet stay planted: they are held where they landed and the legs are solved to reach them; standing
//             bodies take small real steps when they turn or shift; feet follow the ground under them.
import * as THREE from 'three';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const LN2 = Math.LN2;

// ---------------------------------------------------------------------------------------------------------------- data
const NF = 27, AHEAD = [8, 15, 23]; // features per frame; look-ahead of the path in frames (0.27, 0.5, 0.77 s)
const W_POS = [0.7, 1, 1.3], W_DIR = [0.8, 1.2, 1.6], W_FOOT = 0.8, W_FVEL = 1.0, W_HIP = 1.1;
// a neutral body in hip heights: hip joint, thigh, shin, ankle to toes (only for the features)
const LEG = { hip: [0.177, -0.047, 0.004], thigh: -0.382, shin: -0.429, toe: [-0.084, 0.152] };

const rot = (q, i, x, y, z, o) => { // o = q[i] * (x, y, z)
  const qx = q[i], qy = q[i + 1], qz = q[i + 2], qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[0] = x + qw * tx + qy * tz - qz * ty; o[1] = y + qw * ty + qz * tx - qx * tz; o[2] = z + qw * tz + qx * ty - qy * tx; return o;
};

export class MoveSet {
  static _all = new Map();
  /** Load a set once ('m1', 'm2', 'f1' …). */
  static load(name, base = './assets/anim/') {
    if (!this._all.has(name)) {
      const p = Promise.all([fetch(`${base}moves_${name}.json`).then((r) => r.json()), fetch(`${base}moves_${name}.bin`).then((r) => r.arrayBuffer())]).then(([h, b]) => new MoveSet(name, h, b));
      p.catch(() => this._all.delete(name)); this._all.set(name, p);
    }
    return this._all.get(name);
  }
  constructor(name, head, buf) {
    const n = (this.n = head.frames); this.name = name; this.fps = head.fps; this.bones = head.bones; this.nb = head.bones.length; this.takes = head.takes;
    this.q = new Int16Array(buf, 0, n * this.nb * 3); let o = n * this.nb * 6; this.h = new Int16Array(buf, o, n * 3); o += n * 6; this.st = new Int16Array(buf, o, n * 3); o += n * 6; this.ct = new Uint8Array(buf, o, n);
    this.take = new Uint8Array(n); this.takes.forEach((t, k) => this.take.fill(k, t.start, t.start + t.n));
    const ix = Object.fromEntries(this.bones.map((b, i) => [b, i])); this.ix = ix;
    this.swap = this.bones.map((b) => ix[b.startsWith('left') ? 'right' + b.slice(4) : b.startsWith('right') ? 'left' + b.slice(5) : b]);
    // smoothed travel speed of every frame (hip heights per second)
    this.speed = new Float32Array(n);
    for (let f = 0; f < n; f++) { let s = 0, w = 0, g = f; for (let k = 0; k < 5; k++) { s += Math.hypot(this.st[g * 3], this.st[g * 3 + 1]); w++; g = this.next(g); } g = f; for (let k = 0; k < 4; k++) { g = this.prev(g); s += Math.hypot(this.st[g * 3], this.st[g * 3 + 1]); w++; } this.speed[f] = (s / w / 32767) * this.fps; }
    // the highest the hips get around every frame (the top of the bounce)
    this.top = new Float32Array(n); for (let f = 0; f < n; f++) { let m = this.h[f * 3 + 1], g = f, b = f; for (let k = 0; k < 11; k++) { g = this.next(g); b = this.prev(b); m = Math.max(m, this.h[g * 3 + 1], this.h[b * 3 + 1]); } this.top[f] = m / 8192; }
    this._timing(); this._features();
  }
  /** Per frame and foot: frames since the middle of the last ground contact and its half length, the same for the next one. */
  _timing() {
    const A = (this.tm = new Float32Array(this.n * 8));
    for (const t of this.takes) for (let k = 0; k < 2; k++) {
      const runs = [], lo = t.loop ? -t.n : 0, hi = t.loop ? 2 * t.n : t.n; let a = null;
      for (let f = lo; f <= hi; f++) { const on = f < hi && (this.ct[t.start + (((f % t.n) + t.n) % t.n)] >> k) & 1; if (on && a === null) a = f; if (!on && a !== null) { runs.push([(a + f - 1) / 2, (f - a) / 2]); a = null; } }
      for (let f = 0; f < t.n; f++) { let p = null, x = null; for (const r of runs) if (r[0] <= f) p = r; else { x = r; break; } const o = (t.start + f) * 8 + k * 4; A[o] = p ? f - p[0] : 999; A[o + 1] = p ? p[1] : 0; A[o + 2] = x ? x[0] - f : 999; A[o + 3] = x ? x[1] : 0; }
    }
  }
  next(f) { const t = this.takes[this.take[f]]; return f + 1 < t.start + t.n ? f + 1 : t.loop ? t.start : f; }
  prev(f) { const t = this.takes[this.take[f]]; return f > t.start ? f - 1 : t.loop ? t.start + t.n - 1 : f; }
  find(name) { return this.takes.find((t) => t.name === name); }

  /** The middle of every take's arm swing: [take][arm joint * 4], rotations relative to the joint above. */
  get armMean() {
    if (this._arm) return this._arm; const nb = this.nb, D = new Float32Array(nb * 4), js = this.armJ; this._arm = this.takes.map((t) => {
      const M = new Float32Array(js.length * 4), q = new THREE.Quaternion(), p = new THREE.Quaternion(); let first = null;
      for (let f = t.start; f < t.start + t.n; f += 2) { this.frame(f, false, D); js.forEach(([i, j], k) => { q.fromArray(D, i * 4); p.fromArray(D, j * 4).invert().multiply(q); const o = k * 4, s = first && M[o] * p.x + M[o + 1] * p.y + M[o + 2] * p.z + M[o + 3] * p.w < 0 ? -1 : 1; M[o] += p.x * s; M[o + 1] += p.y * s; M[o + 2] += p.z * s; M[o + 3] += p.w * s; }); first = true; }
      for (let o = 0; o < M.length; o += 4) { const n = 1 / (Math.hypot(M[o], M[o + 1], M[o + 2], M[o + 3]) || 1); for (let a = 0; a < 4; a++) M[o + a] *= n; } return M;
    }); return this._arm;
  }
  get armJ() { return (this._armJ ||= ['left', 'right'].flatMap((s) => [['Shoulder', 'upperChest'], ['UpperArm', s + 'Shoulder'], ['LowerArm', s + 'UpperArm'], ['Hand', s + 'LowerArm']].map(([b, p]) => [this.ix[s + b], this.ix[p]]))); }

  /** World rotations of frame f into D (nb * 4), optionally mirrored left to right. */
  frame(f, mirror, D) {
    const q = this.q, nb = this.nb, o = f * nb * 3;
    for (let i = 0; i < nb; i++) {
      const s = o + (mirror ? this.swap[i] : i) * 3, x = q[s] / 32767, y = q[s + 1] / 32767, z = q[s + 2] / 32767, w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)), j = i * 4;
      if (mirror) { D[j] = x; D[j + 1] = -y; D[j + 2] = -z; } else { D[j] = x; D[j + 1] = y; D[j + 2] = z; } D[j + 3] = w;
    }
    return D;
  }

  _features() {
    const { n, nb, ix } = this, F = (this.F = new Float32Array(n * 2 * NF)), D = new Float32Array(nb * 4), p = [0, 0, 0], foot = new Float32Array(n * 6), hip = new Float32Array(n * 3);
    for (let f = 0; f < n; f++) {
      this.frame(f, false, D); const hx = this.h[f * 3] / 8192, hy = this.h[f * 3 + 1] / 8192 + 1, hz = this.h[f * 3 + 2] / 8192; hip[f * 3] = hx; hip[f * 3 + 1] = hy; hip[f * 3 + 2] = hz;
      ['left', 'right'].forEach((s, k) => {
        const sg = k ? -1 : 1; let x = hx, y = hy, z = hz; rot(D, ix.hips * 4, LEG.hip[0] * sg, LEG.hip[1], LEG.hip[2], p); x += p[0]; y += p[1]; z += p[2];
        rot(D, ix[s + 'UpperLeg'] * 4, 0, LEG.thigh, 0, p); x += p[0]; y += p[1]; z += p[2]; rot(D, ix[s + 'LowerLeg'] * 4, 0, LEG.shin, 0, p); x += p[0]; y += p[1]; z += p[2];
        rot(D, ix[s + 'Foot'] * 4, 0, LEG.toe[0], LEG.toe[1], p); const j = f * 6 + k * 3; foot[j] = x + p[0]; foot[j + 1] = y + p[1]; foot[j + 2] = z + p[2];
      });
    }
    const st = this.st, fps = this.fps;
    const vel = (arr, w, off, f, out) => { // world velocity of a point given in the moving frame: its own change plus the path's step and turn
      const g = this.next(f), a = f * w + off, b = g * w + off, sx = st[g * 3] / 32767, sz = st[g * 3 + 1] / 32767, dy = st[g * 3 + 2] / 32767, last = g === f; const c = Math.cos(dy), s = Math.sin(dy), bx = arr[b], bz = arr[b + 2];
      out[0] = last ? 0 : (c * bx + s * bz + sx - arr[a]) * fps; out[1] = last ? 0 : (arr[b + 1] - arr[a + 1]) * fps; out[2] = last ? 0 : (-s * bx + c * bz + sz - arr[a + 2]) * fps; return out;
    };
    for (let f = 0; f < n; f++) {
      const o = f * NF; let x = 0, z = 0, yaw = 0, g = f, k = 0;
      for (let i = 1; i <= AHEAD[2]; i++) {
        const h = this.next(g), t = this.takes[this.take[g]]; const sx = st[h * 3] / 32767, sz = st[h * 3 + 1] / 32767, dy = h === g && !t.loop ? 0 : st[h * 3 + 2] / 32767; // (past the end of a take: keep going straight)
        x += Math.cos(yaw) * sx + Math.sin(yaw) * sz; z += -Math.sin(yaw) * sx + Math.cos(yaw) * sz; yaw += dy; g = h;
        if (i === AHEAD[k]) { F[o + k * 2] = x; F[o + k * 2 + 1] = z; F[o + 6 + k * 2] = Math.sin(yaw); F[o + 7 + k * 2] = Math.cos(yaw); k++; }
      }
      for (let j = 0; j < 6; j++) F[o + 12 + j] = foot[f * 6 + j];
      vel(foot, 6, 0, f, p); F[o + 18] = p[0]; F[o + 19] = p[1]; F[o + 20] = p[2]; vel(foot, 6, 3, f, p); F[o + 21] = p[0]; F[o + 22] = p[1]; F[o + 23] = p[2]; vel(hip, 3, 0, f, p); F[o + 24] = p[0]; F[o + 25] = p[1]; F[o + 26] = p[2];
    }
    // mirrored copies
    for (let f = 0; f < n; f++) {
      const a = f * NF, b = (f + n) * NF; for (let k = 0; k < 3; k++) { F[b + k * 2] = -F[a + k * 2]; F[b + k * 2 + 1] = F[a + k * 2 + 1]; F[b + 6 + k * 2] = -F[a + 6 + k * 2]; F[b + 7 + k * 2] = F[a + 7 + k * 2]; }
      for (const o of [12, 18]) for (let k = 0; k < 2; k++) { const s = a + o + (1 - k) * 3, d = b + o + k * 3; F[d] = -F[s]; F[d + 1] = F[s + 1]; F[d + 2] = F[s + 2]; } F[b + 24] = -F[a + 24]; F[b + 25] = F[a + 25]; F[b + 26] = F[a + 26];
    }
    // scale every group by its spread, then by its importance
    const groups = [[0, 2, W_POS[0]], [2, 2, W_POS[1]], [4, 2, W_POS[2]], [6, 2, W_DIR[0]], [8, 2, W_DIR[1]], [10, 2, W_DIR[2]], [12, 3, W_FOOT], [15, 3, W_FOOT], [18, 3, W_FVEL], [21, 3, W_FVEL], [24, 3, W_HIP]];
    this.scale = new Float32Array(NF);
    for (const [o, c, w] of groups) { const m = new Float64Array(c), v = new Float64Array(c); for (let f = 0; f < 2 * n; f++) for (let j = 0; j < c; j++) m[j] += F[f * NF + o + j]; for (let j = 0; j < c; j++) m[j] /= 2 * n; for (let f = 0; f < 2 * n; f++) for (let j = 0; j < c; j++) v[j] += (F[f * NF + o + j] - m[j]) ** 2; const sd = Math.sqrt(v.reduce((a, b) => a + b, 0) / (2 * n) / c) || 1; for (let j = 0; j < c; j++) this.scale[o + j] = w / sd; }
    for (let f = 0; f < 2 * n; f++) for (let j = 0; j < NF; j++) F[f * NF + j] *= this.scale[j];
    // where a search may land: not in idles, not in the last moments of a take
    this.bias = new Float32Array(n); this.takes.forEach((t) => { if (!t.loop) this.bias.fill(0.45, t.start, t.start + t.n); });
    this.ok = new Uint8Array(n); this.takes.forEach((t) => { const ends = t.loop ? 0 : this.speed[t.start + t.n - 1] > 0.3 ? 14 : 3; if (t.tag !== 'idle') this.ok.fill(1, t.start, t.start + t.n - ends); });
  }

  /** Cost of being at frame i (0 … 2n: mirrored from n on) for the query. */
  cost(i, query) { let c = this.bias[i % this.n]; const F = this.F, o = i * NF; for (let j = 0; j < NF; j++) { const d = F[o + j] - query[j]; c += d * d; } return c; }
  search(query, best, bestCost) {
    const F = this.F, n = this.n, ok = this.ok, bias = this.bias;
    for (let i = 0; i < 2 * n; i++) {
      const m = i < n ? i : i - n; if (!ok[m]) continue; let c = bias[m]; const o = i * NF;
      for (let j = 0; j < NF; j += 3) { const a = F[o + j] - query[j], b = F[o + j + 1] - query[j + 1], d = F[o + j + 2] - query[j + 2]; c += a * a + b * b + d * d; if (c >= bestCost) break; }
      if (c < bestCost) { bestCost = c; best = i; }
    }
    this.bestCost = bestCost; return best;
  }
}

// --------------------------------------------------------------------------------------------------------------- mover
const _a = Q(), _b = Q(), _c = Q();
/** rotation vector of the quaternion at q[i], shortest way round */
const logq = (x, y, z, w, o, i) => { if (w < 0) { x = -x; y = -y; z = -z; w = -w; } const s = Math.hypot(x, y, z), k = s < 1e-6 ? 2 : (2 * Math.atan2(s, w)) / s; o[i] = x * k; o[i + 1] = y * k; o[i + 2] = z * k; };

export class Mover {
  /**
   * @param ch   Character (rig, rest, scale, isVRM0, root)
   * @param set  MoveSet
   * @param cfg  { stand, half (seconds a change takes to half fade), rate: [min, max], idles }
   */
  constructor(ch, set, cfg = {}) {
    this.ch = ch; this.set = set; this.cfg = cfg; const R = ch.rig, nb = set.nb; this.hipH = ch.rest.hips.y * ch.scale;
    this.lib = set.bones.map((b) => R.index.get(b)); this.has = this.lib.map((i) => R.present[i]);
    const back = new Map(this.lib.map((l, i) => [l, i])); this.par = this.lib.map((l) => (R.parentIdx[l] < 0 ? -1 : back.get(R.parentIdx[l])));
    this.D0 = new Float32Array(nb * 4); this.D1 = new Float32Array(nb * 4); this.D = new Float32Array(nb * 4);
    this.L = new Float32Array(nb * 4); this.Ln = new Float32Array(nb * 4); this.out = new Float32Array(nb * 4); this.prev = new Float32Array(nb * 4); // local rotations: sampled, sampled a moment later, shown, shown last frame
    this.off = new Float32Array(nb * 3); this.vel = new Float32Array(nb * 3); this.w = new Float32Array(nb * 3);
    this.h = new Float32Array(3); this.hn = new Float32Array(3); this.hout = new Float32Array(3); this.hprev = new Float32Array(3); this.hoff = new Float32Array(3); this.hvel = new Float32Array(3); this.hw = new Float32Array(3);
    this.query = new Float32Array(NF); this.reset();
  }
  reset() {
    const idle = this.set.takes.find((t) => t.tag === 'idle') || this.set.takes[0]; this.f = idle.start + Math.random() * (idle.n - 2); this.mirror = false; this.idle = true; this.idleT = 0; this.idleDur = 4 + Math.random() * 4;
    this.rate = 1; this.stride = 1; this.fit = 1; this.timer = 0; this.still = 1; this.fresh = true; this.contact = [1, 1]; this.until = [0, 0]; this.since = [0, 0]; this.ahead = [0, 0]; this.lift = [0, 0]; this.ex = 0; this.soft = 0; this.bob = 0; this.speed = 0; this.off.fill(0); this.vel.fill(0); this.hoff.fill(0); this.hvel.fill(0); this.w.fill(0); this.hw.fill(0); this.want = 0; this.wantDir = 0;
  }
  get index() { return Math.floor(this.f) + (this.mirror ? this.set.n : 0); }

  _sample(f, mirror, L, h) {
    const S = this.set, nb = S.nb, a = Math.floor(f), k = f - a, b = S.next(a), D0 = S.frame(a, mirror, this.D0), D1 = S.frame(b, mirror, this.D1), D = this.D;
    for (let j = 0; j < nb * 4; j += 4) {
      const s = D0[j] * D1[j] + D0[j + 1] * D1[j + 1] + D0[j + 2] * D1[j + 2] + D0[j + 3] * D1[j + 3] < 0 ? -k : k, r = 1 - k; const x = D0[j] * r + D1[j] * s, y = D0[j + 1] * r + D1[j + 1] * s, z = D0[j + 2] * r + D1[j + 2] * s, w = D0[j + 3] * r + D1[j + 3] * s, m = 1 / Math.hypot(x, y, z, w); D[j] = x * m; D[j + 1] = y * m; D[j + 2] = z * m; D[j + 3] = w * m;
    }
    for (let i = 0; i < nb; i++) { // to local rotations of this skeleton
      const j = i * 4, p = this.par[i]; let x = D[j], y = D[j + 1], z = D[j + 2], w = D[j + 3];
      if (p >= 0) { const q = p * 4, px = -D[q], py = -D[q + 1], pz = -D[q + 2], pw = D[q + 3], nx = pw * x + px * w + py * z - pz * y, ny = pw * y - px * z + py * w + pz * x, nz = pw * z + px * y - py * x + pz * w, nw = pw * w - px * x - py * y - pz * z; x = nx; y = ny; z = nz; w = nw; }
      L[j] = x; L[j + 1] = y; L[j + 2] = z; L[j + 3] = w;
    }
    const calm = this.cfg.calm ?? 1; if (calm < 1) { // a quieter arm swing around the same middle
      const M = S.armMean[S.take[a]], js = S.armJ; for (let n = 0; n < js.length; n++) {
        const [i, pi] = js[n]; if (this.par[i] !== pi) continue; const o = (mirror ? (n + js.length / 2) % js.length : n) * 4, j = i * 4, sy = mirror ? -1 : 1, mx = M[o], my = M[o + 1] * sy, mz = M[o + 2] * sy, mw = M[o + 3]; const t = mx * L[j] + my * L[j + 1] + mz * L[j + 2] + mw * L[j + 3] < 0 ? -calm : calm, r = 1 - calm;
        const x = mx * r + L[j] * t, y = my * r + L[j + 1] * t, z = mz * r + L[j + 2] * t, w = mw * r + L[j + 3] * t, m = 1 / Math.hypot(x, y, z, w); L[j] = x * m; L[j + 1] = y * m; L[j + 2] = z * m; L[j + 3] = w * m;
      }
    }
    const H = S.h, m = mirror ? -1 : 1; h[0] = (m * (H[a * 3] + (H[b * 3] - H[a * 3]) * k)) / 8192; h[1] = (H[a * 3 + 1] + (H[b * 3 + 1] - H[a * 3 + 1]) * k) / 8192; h[2] = (H[a * 3 + 2] + (H[b * 3 + 2] - H[a * 3 + 2]) * k) / 8192;
  }

  /** Jump to another moment, keeping the momentum of every joint. */
  jump(i, half) {
    const S = this.set, f = i % S.n, mirror = i >= S.n, nb = S.nb, dt = 1 / S.fps; this.half = half ?? this.cfg.half ?? 0.1;
    this._sample(f, mirror, this.L, this.h); this._sample(S.next(f), mirror, this.Ln, this.hn);
    if (!this.fresh) {
      const v = [0, 0, 0], L = this.L, O = this.out, N = this.Ln;
      for (let k = 0; k < nb; k++) {
        const j = k * 4, o = k * 3; // offset = shown * new^-1 ; its speed = shown speed - new speed
        _a.set(O[j], O[j + 1], O[j + 2], O[j + 3]); _b.set(-L[j], -L[j + 1], -L[j + 2], L[j + 3]); _a.multiply(_b); logq(_a.x, _a.y, _a.z, _a.w, this.off, o);
        _c.set(N[j], N[j + 1], N[j + 2], N[j + 3]).multiply(_b); logq(_c.x, _c.y, _c.z, _c.w, v, 0); for (let a = 0; a < 3; a++) this.vel[o + a] = clamp(this.w[o + a] - (v[a] / dt) * this.rate, -14, 14);
      }
      for (let a = 0; a < 3; a++) { this.hoff[a] = this.hout[a] - this.h[a]; this.hvel[a] = clamp(this.hw[a] - ((this.hn[a] - this.h[a]) / dt) * this.rate, -4, 4); }
    }
    this.f = f; this.mirror = mirror; this.jumps = (this.jumps || 0) + 1;
  }

  /**
   * @param c  { vx, vz: speed over the ground (m/s, world), yaw, want: speed it is heading for (m/s), path: [{x, z, yaw} × 3] where it will be
   *           after 0.27 / 0.5 / 0.77 s relative to now (world), moving: false while something else holds the body still }
   */
  update(dt, c) {
    const S = this.set, H = this.hipH, sp = Math.hypot(c.vx, c.vz) / H, want = c.want / H; this.speed = sp; dt = Math.min(dt, 0.1);
    // how much faster (or slower) the body goes than anything in the takes: the path is read at their scale
    const ref = Math.max(sp, want), top = this.cfg.top ?? 4.3; let g = ref;
    if (this.gait === 'run' ? ref > 2.1 : ref > 2.6) { this.gait = 'run'; g = ref < 3.6 ? 3.6 : ref < top ? ref : top + (ref - top) * 0.1; } else { this.gait = 'walk'; g = Math.min(ref, 1.6); }
    const fit = ref > 0.05 ? g / ref : 1; this.fit += (fit - this.fit) * Math.min(1, dt * 10);
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), q = this.query, F = S.F, cur = this.index * NF, sc = S.scale; let turnAhead = 0;
    for (let k = 0; k < 3; k++) { const p = c.path[k], x = (p.x / H) * this.fit, z = (p.z / H) * this.fit; q[k * 2] = (cy * x - sy * z) * sc[k * 2]; q[k * 2 + 1] = (sy * x + cy * z) * sc[k * 2 + 1]; const a = p.yaw - c.yaw; q[6 + k * 2] = Math.sin(a) * sc[6 + k * 2]; q[7 + k * 2] = Math.cos(a) * sc[7 + k * 2]; turnAhead = a; }
    for (let j = 12; j < NF; j++) q[j] = F[cur + j];
    // standing still for a moment: over to the idles
    const rest = sp < 0.06 && want < 0.06; this.still = rest ? this.still + dt : 0; this.timer -= dt;
    const changed = Math.abs(want - this.want) > 0.9 || (want > 0.1 && Math.abs(wrap(c.dir - this.wantDir)) > 0.5); if (changed) { this.want = want; this.wantDir = c.dir; }
    if (this.idle) {
      this.idleT += dt; if (!rest) { this.idle = false; this.timer = 0; } else if (this.idleT > this.idleDur) this._nextIdle();
    } else if (rest && (this.still > 0.9 || (this.still > 0.12 && S.speed[Math.floor(this.f)] < 0.12))) { this.idle = true; this._nextIdle(0.16); }
    if (!this.idle && (this.timer <= 0 || (changed && this.timer < 0.07))) {
      this.timer = 0.1; const i = this.index, t = S.takes[S.take[Math.floor(this.f)]], end = !t.loop && this.f > t.start + t.n - 3; const here = end || t.tag === 'idle' ? Infinity : S.cost(i, q); const b = S.search(q, i, here === Infinity ? Infinity : here * 0.82 - 0.15);
      if (b !== i || here === Infinity) { const df = Math.abs((b % S.n) - this.f); if (here === Infinity || (b >= S.n) !== this.mirror || df > 4) this.jump(b); }
    }
    // fit the steps to the ground: quicker steps first, then slightly longer ones; what is left over is made up in the air
    // (a runner's foot is down for a shorter time the faster he goes, it never stretches further)
    const vc = S.speed[Math.floor(this.f)]; let r = 1, s = 1; const gait = !this.idle && vc > 0.25;
    if (gait) { const k = sp / vc, [lo, hi] = this.cfg.rate || [0.8, 1.5]; r = clamp(Math.pow(Math.max(k, 0.01), this.cfg.tempo ?? 0.55), lo, hi); s = clamp(k / r, 0.12, this.gait === 'run' ? this.cfg.long ?? 1.12 : 1.3); }
    this.rate += (r - this.rate) * Math.min(1, dt * 12); this.stride += (s - this.stride) * Math.min(1, dt * 14);
    const ex = gait ? Math.max(0, sp / this.rate - vc * this.stride) / S.fps : 0; this.ex += (ex - this.ex) * Math.min(1, dt * 12); // ground speed the animated foot lacks (hip heights per frame of the take)
    const bk = gait && this.gait === 'run' && this.rate > 1 ? 1 - Math.pow(this.rate, -1.7) : 0; this.soft += (bk - this.soft) * Math.min(1, dt * 6);
    // play on
    let nf = this.f + dt * S.fps * this.rate; const t = S.takes[S.take[Math.floor(this.f)]], e = t.start + t.n; if (nf >= e - (t.loop ? 0 : 1)) nf = t.loop ? nf - t.n : e - 1.001; this.f = nf;
    this._sample(this.f, this.mirror, this.L, this.h); this._steps(sp); this.bob = this.soft > 0.01 ? Math.max(0, S.top[Math.floor(this.f)] - this.h[1]) * this.soft : 0; // quicker steps bounce less
    this._settle(dt); return this;
  }
  /** When each foot is down, how soon it will be, and how far ahead of (or behind) the animated place it has to be. */
  _steps(sp) {
    const S = this.set, fi = Math.floor(this.f), fr = this.f - fi, T = S.tm, r = Math.max(this.rate, 0.05), reach = this.cfg.reach ?? 0.78, most = sp > 0.3 ? (reach * S.fps * r) / (2 * sp) : 999;
    for (let k = 0; k < 2; k++) {
      const o = fi * 8 + (this.mirror ? 1 - k : k) * 4, a = T[o] + fr, ha = Math.min(T[o + 1], most), b = T[o + 2] - fr, hb = Math.min(T[o + 3], most), e = this.ex; let x = 0;
      if (a <= ha) x = -e * a; else if (b <= hb) x = e * b; else if (e > 1e-5) { // in the air: from where it left the ground to where it lands, leaving and arriving with the ground's speed
        const A = a > 900 ? 12 : a - ha, B = b > 900 ? 12 : b - hb, L = A + B, u = A / L, h = e * ((ha || hb) + (hb || ha)) / 2, m = Math.max(-3.2 * h, -e * L), u2 = u * u, u3 = u2 * u; x = h * (-4 * u3 + 6 * u2 - 1) + m * (2 * u3 - 3 * u2 + u);
      }
      const on = a <= ha || b <= hb; this.contact[k] = on ? 1 : 0; this.until[k] = on ? 0 : (b - hb) / S.fps / r; this.since[k] = on ? 0 : (a - ha) / S.fps / r; this.ahead[k] = x;
      this.lift[k] = on || (a > T[o + 1] && b > T[o + 3]) ? 0 : 1; // the take has the foot down here, the body has not
    }
  }
  _nextIdle(half = 0.28) {
    const S = this.set, list = S.takes.filter((t) => t.tag === 'idle'); const t = list[Math.floor(Math.random() * list.length)]; this.idleT = 0; this.idleDur = Math.min(t.n / S.fps - 0.4, 3.5 + Math.random() * 6);
    const at = t.start + Math.floor(Math.random() * Math.max(1, t.n - this.idleDur * S.fps - 4)); this.jump(at + (Math.random() < 0.5 ? S.n : 0), half);
  }
  /** Add what is left of the last change and let it die out like a damped spring. */
  _settle(dt) {
    const nb = this.set.nb, y = (2 * LN2) / (this.half || 0.1), e = Math.exp(-y * dt), L = this.L, O = this.out, P = this.prev; P.set(O); this.hprev.set(this.hout);
    for (let k = 0; k < nb; k++) {
      const j = k * 4, o = k * 3; for (let a = 0; a < 3; a++) { const x = this.off[o + a], v = this.vel[o + a], j1 = v + x * y; this.off[o + a] = e * (x + j1 * dt); this.vel[o + a] = e * (v - j1 * y * dt); }
      const x = this.off[o], yy = this.off[o + 1], z = this.off[o + 2], th = Math.hypot(x, yy, z); if (th > 1e-5) { const s = Math.sin(th / 2) / th; _a.set(x * s, yy * s, z * s, Math.cos(th / 2)); _b.set(L[j], L[j + 1], L[j + 2], L[j + 3]); _a.multiply(_b); O[j] = _a.x; O[j + 1] = _a.y; O[j + 2] = _a.z; O[j + 3] = _a.w; } else { O[j] = L[j]; O[j + 1] = L[j + 1]; O[j + 2] = L[j + 2]; O[j + 3] = L[j + 3]; }
      if (!this.fresh && dt > 1e-4) { _a.set(O[j], O[j + 1], O[j + 2], O[j + 3]); _b.set(-P[j], -P[j + 1], -P[j + 2], P[j + 3]); _a.multiply(_b); logq(_a.x, _a.y, _a.z, _a.w, this.w, o); for (let a = 0; a < 3; a++) this.w[o + a] /= dt; }
    }
    for (let a = 0; a < 3; a++) { const x = this.hoff[a], v = this.hvel[a], j1 = v + x * y; this.hoff[a] = e * (x + j1 * dt); this.hvel[a] = e * (v - j1 * y * dt); this.hout[a] = this.h[a] + this.hoff[a]; if (!this.fresh && dt > 1e-4) this.hw[a] = (this.hout[a] - this.hprev[a]) / dt; }
    this.fresh = false;
  }
  /** Write the shown pose into a library pose (fingers are left alone). */
  write(pose) {
    const s = this.ch.isVRM0 ? -1 : 1, O = this.out, q = pose.q; for (let i = 0; i < this.lib.length; i++) { if (!this.has[i]) continue; const j = i * 4, k = this.lib[i] * 4; q[k] = O[j] * s; q[k + 1] = O[j + 1]; q[k + 2] = O[j + 2] * s; q[k + 3] = O[j + 3]; }
    pose.h[0] = this.hout[0] * s; pose.h[1] = this.hout[1]; pose.h[2] = this.hout[2] * s; return pose;
  }
}

// ---------------------------------------------------------------------------------------------------------------- feet
export class Feet {
  /** @param ch Character; @param cfg { keep: how far a planted foot may trail before it lets go (leg lengths), step: how far a standing foot may be off before it steps } */
  constructor(ch, cfg = {}) {
    this.ch = ch; this.cfg = cfg; const r = ch.rest, m = ch.isVRM0 ? -1 : 1; this.m0 = m;
    this.side = ['left', 'right'].map((s) => {
      const toe = (r[s + 'Toes'] || new THREE.Vector3(0, -0.1 * r.hips.y, 0.17 * r.hips.y * m)).clone(), up = r[s + 'UpperLeg'], lo = r[s + 'LowerLeg'], ft = r[s + 'Foot'], y = r.hips.y + up.y + lo.y + ft.y;
      return { s, hip: up.clone(), l1: lo.length(), l2: ft.length(), d1: lo.clone().normalize(), d2: ft.clone().normalize(), toe, ankleY: y, toeY: y + toe.y, on: false, at: V(), yaw: 0, off: V(), ov: V(), yo: 0, yv: 0, step: null, plant: 0, gy: 0, up: 0, sg: Math.sign(up.x) || 1, pW: V(), pyaw: 0, seen: false,
        hj: V(), knee: V(), ank: V(), tip: V(), qu: Q(), ql: Q(), qf: Q(), qt: Q(), T: V(), A: V(), W: V(), wyaw: 0 };
    });
    this.leg = this.side[0].l1 + this.side[0].l2; this.hw = Math.abs(this.side[0].hip.x); this.gap = cfg.gap ?? 1.2; this.apart = cfg.gapMove ?? clamp((ch.bodyMap?.shin || 0) * 0.97 / Math.max(this.hw, 1e-4), 0.6, 0.86); /* room for its own shins to pass */ this.drop = 0; this.dropV = 0; this.raise = 0; this.pos = V(); this.has = false;
  }
  reset() { for (const f of this.side) { f.on = false; f.step = null; f.off.set(0, 0, 0); f.ov.set(0, 0, 0); f.yo = f.yv = 0; f.plant = 0; f.gy = 0; f.up = 0; f.seen = false; } this.has = false; this.drop = this.dropV = this.raise = 0; }

  /**
   * Solve the legs of `pose` (library rotations) with the pelvis at `hips` (skeleton units; moved down when a leg can't reach).
   * @param o { w: weight 0…1, contact: [l, r], stride, dir: {x, z} travel direction in the body's frame, moving, ground(x, z) -> height, air, lean }
   */
  solve(pose, hips, dt, o) {
    const ch = this.ch, R = ch.rig, q = pose.q, sc = ch.scale, m0 = this.m0, M = ch.vrm.scene; if (o.w < 0.01) { this.reset(); return; }
    ch.root.updateMatrix(); M.updateMatrix(); const W = _m1.multiplyMatrices(ch.root.matrix, M.matrix), I = _m2.copy(W).invert(); // (in the space the character stands in: on a moving platform its feet move along)
    const base = _p.setFromMatrixPosition(W); const ryaw = Math.atan2(W.elements[8], W.elements[10]); // heading of the skeleton's +Z in the world
    if (!this.has || base.distanceToSquared(this.pos) > (2.2 * this.leg * sc) ** 2) { for (const f of this.side) { f.on = false; f.step = null; f.off.set(0, 0, 0); f.ov.set(0, 0, 0); f.yo = f.yv = 0; f.seen = false; } this.has = true; } this.pos.copy(base);
    const get = (b, out) => { const j = R.index.get(b) * 4; return out.set(q[j], q[j + 1], q[j + 2], q[j + 3]); }, put = (b, v) => { const j = R.index.get(b) * 4; q[j] = v.x; q[j + 1] = v.y; q[j + 2] = v.z; q[j + 3] = v.w; };
    const Qh = get('hips', _q1), dx = o.dir.x * m0, dz = o.dir.z * m0, still = !o.moving && !o.air, keep = (this.cfg.keep ?? 0.32) * this.leg * sc, y = (2 * LN2) / 0.085, e = Math.exp(-y * dt); let need = 0; this.gap += ((o.moving ? this.apart : o.byHeight ? 0 : this.cfg.gap ?? 1.2) - this.gap) * Math.min(1, dt * 7);
    // 1. where the animation puts each foot, with the stride fitted to the speed
    this.side.forEach((f, k) => {
      f.hj.copy(f.hip).applyQuaternion(Qh).add(hips); f.qu.copy(Qh).multiply(get(f.s + 'UpperLeg', _q2)); f.knee.copy(f.d1).multiplyScalar(f.l1).applyQuaternion(f.qu).add(f.hj);
      f.ql.copy(f.qu).multiply(get(f.s + 'LowerLeg', _q2)); f.ank.copy(f.d2).multiplyScalar(f.l2).applyQuaternion(f.ql).add(f.knee); f.qf.copy(f.ql).multiply(get(f.s + 'Foot', _q2)); f.tip.copy(f.toe).applyQuaternion(f.qf).add(f.ank);
      if (ch.bones[f.s + 'Toes']) f.qt.copy(f.qf).multiply(get(f.s + 'Toes', _q2));
    });
    // this body's own proportions: the hips ride where the standing foot meets the ground with the performer's knees
    let up = null; if (!o.byHeight && !o.air) this.side.forEach((f, k) => { if (o.contact[k]) { const c = f.toeY - f.tip.y; if (up === null || c > up) up = c; } });
    if (o.byHeight || o.air) up = 0; else if (o.hold && still) up = null; // (the pelvis is where the acting puts it)
    if (up !== null) this.raise += (clamp(up, -0.1 * this.leg, 0.14 * this.leg) - this.raise) * Math.min(1, dt * (o.moving ? 9 : 5));
    const rise = (this.raise + (o.moving && o.bob ? o.bob * ch.rest.hips.y : 0)) * o.w; hips.y += rise;
    this.side.forEach((f, k) => {
      f.hj.y += rise; f.knee.y += rise; f.ank.y += rise; f.tip.y += rise;
      f.T.copy(f.tip); f.A.copy(f.ank); if (!o.byHeight) { const a = (f.tip.x - hips.x) * dx + (f.tip.z - hips.z) * dz, d = (a * (o.stride - 1) + (o.ahead ? o.ahead[k] * ch.rest.hips.y : 0)) * o.w; f.T.x += dx * d; f.T.z += dz * d; }
      if (this.gap > 0.01) { const w = 0.22 * this.hw, d = (this.gap * this.hw - ((f.ank.x + f.tip.x) / 2 - hips.x) * f.sg) / w, p = (d > 20 ? d : Math.log1p(Math.exp(d))) * w * o.w; f.T.x += p * f.sg; f.A.x += p * f.sg; } // never closer to the middle than this: no crossing shins
      // 2. on the ground or in the air
      const on = !!o.contact[k] && !o.air && f.tip.y < f.toeY + (o.byHeight ? 0.05 : 0.12) * this.leg; f.want = on; f.W.copy(f.T).applyMatrix4(W); const g = o.ground ? o.ground(f.W.x, f.W.z) - base.y : 0; f.gy += (clamp(g, -0.3 * this.leg * sc, 0.3 * this.leg * sc) - f.gy) * Math.min(1, dt * 16); const soon = o.moving && o.until && o.until[k] < 0.05; f.plant += ((on || soon ? 1 : 0) - f.plant) * Math.min(1, dt * (on || soon ? 26 : 16));
      const clear = o.moving && o.until && !on ? Math.min(1, Math.min(o.until[k], o.since[k]) / 0.07) : 0; f.up += (clear - f.up) * Math.min(1, dt * 40); // a swinging foot clears the ground
      const low = f.toeY * sc, hy = f.W.y - base.y; const c0 = 0.05 * this.leg * sc, y0 = Math.max(low * 0.94, hy + (low - hy) * f.plant), dc = (low + f.up * c0 - y0) / (0.25 * c0); f.W.y = base.y + f.gy + y0 + (f.up > 0.01 ? Math.log1p(Math.exp(Math.min(dc, 30))) * 0.25 * c0 * f.up : 0); _f.set(0, 0, 1).applyQuaternion(f.qf); f.wyaw = Math.atan2(_f.x, _f.z) + ryaw;
    });
    // 3. hold planted feet, let the others go smoothly
    this.side.forEach((f, k) => {
      const other = this.side[1 - k]; _f.set(0, 0, 0);
      const fx = f.seen ? (f.W.x - f.pW.x) / Math.max(dt, 1e-3) : 0, fz = f.seen ? (f.W.z - f.pW.z) / Math.max(dt, 1e-3) : 0, fy = f.seen ? wrap(f.wyaw - f.pyaw) / Math.max(dt, 1e-3) : 0; f.pW.copy(f.W); f.pyaw = f.wyaw; f.seen = true;
      if (f.step && !still) { f.step = null; f.on = false; f.lift = 0; f.ov.set(0, 0, 0); f.yv = 0; } // walking off in the middle of a step: carry on from there
      if (f.step) { // a small real step to where the foot belongs now
        const s = f.step; s.t += dt; const u = Math.min(1, s.t / s.T), a = u * u * (3 - 2 * u); f.at.lerpVectors(s.from, f.W, a); f.at.y += Math.sin(Math.PI * u) * s.lift; f.yaw = s.yaw + wrap(f.wyaw - s.yaw) * a; f.lift = Math.sin(Math.PI * u); if (u >= 1) { f.step = null; f.on = true; f.lift = 0; f.landed = true; }
        f.off.subVectors(f.at, f.W); f.yo = wrap(f.yaw - f.wyaw); f.ov.set(0, 0, 0); f.yv = 0; return;
      }
      if (f.want && !f.on) { f.on = true; f.at.copy(f.W).add(f.off); f.yaw = f.wyaw + f.yo; f.landed = true; f.far = Math.hypot(f.off.x, f.off.z); }
      if (f.on) {
        f.at.y = f.W.y; const d = Math.hypot(f.at.x - f.W.x, f.at.z - f.W.z), ya = wrap(f.yaw - f.wyaw);
        if (still) { const lim = (o.hold ? 0.4 : this.cfg.step ?? 0.13) * this.leg * sc; if (f.want && (d > lim || Math.abs(ya) > 0.5) && !other.step && (other.on || !other.want)) { const od = Math.hypot(other.at.x - other.W.x, other.at.z - other.W.z) + Math.abs(wrap(other.yaw - other.wyaw)) * 0.1; if (d + Math.abs(ya) * 0.1 >= od || !other.on) { f.step = { t: 0, T: clamp(0.24 + d / (this.leg * sc) * 0.25, 0.24, 0.4), from: f.at.clone(), yaw: f.yaw, lift: (0.05 + 0.12 * Math.min(1, d / (this.leg * sc))) * this.leg * sc }; return; } } if (!f.want) f.on = false; } else if (!f.want || d > Math.max(keep, (f.far || 0) + 0.6 * keep)) f.on = false;
        f.off.subVectors(f.at, f.W); f.yo = clamp(ya, -0.9, 0.9); if (f.on) { f.ov.set(0, 0, 0); f.yv = 0; return; }
        f.ov.set(clamp(-fx, -9, 9), 0, clamp(-fz, -9, 9)); f.yv = clamp(-fy, -9, 9); return; // it leaves the ground from rest, not with a jerk
      }
      // let go: what is left of the hold fades like a damped spring
      for (const a of ['x', 'y', 'z']) { const x = f.off[a], v = f.ov[a], j1 = v + x * y; f.off[a] = e * (x + j1 * dt); f.ov[a] = e * (v - j1 * y * dt); } const j1 = f.yv + f.yo * y, x0 = f.yo; f.yo = e * (x0 + j1 * dt); f.yv = e * (f.yv - j1 * y * dt);
    });
    // 4. targets back in the skeleton's frame; lower the pelvis when a planted leg can't reach
    this.side.forEach((f) => {
      f.T.copy(f.W).addScaledVector(f.off, o.w).applyMatrix4(I); _q2.setFromAxisAngle(_up, f.yo * o.w); f.qf.premultiply(_q2); if (ch.bones[f.s + 'Toes']) f.qt.premultiply(_q2); f.A.copy(f.toe).applyQuaternion(f.qf).negate().add(f.T); f.A.y = Math.max(f.A.y, f.ankleY * 0.86 + f.gy / sc);
      const d = f.A.distanceTo(f.hj), L = (f.l1 + f.l2) * 0.995; if (f.on && d > L) need = Math.max(need, Math.min(d - L, 0.3 * this.leg));
    });
    const [fl, fr] = this.side, lim = o.moving ? Math.min(0.16, 0.025 + Math.abs(fl.gy - fr.gy) / sc / this.leg) * this.leg : 0.16 * this.leg; need = Math.min(need, lim) * o.w; const ky = 26; this.dropV += ((need - this.drop) * ky * ky - 2 * ky * this.dropV) * Math.min(dt, 0.03); this.drop = clamp(this.drop + this.dropV * dt, 0, lim); hips.y -= this.drop;
    // 5. solve each leg: hip to ankle with the knee kept in its own plane; the heel lifts when the leg is fully stretched
    for (const f of this.side) {
      f.hj.y -= this.drop; f.knee.y -= this.drop; f.ank.y -= this.drop; const F1 = f.l1 + f.l2, g = f.plant, near = (0.88 + 0.104 * g) * F1, far = (0.972 + 0.028 * g) * F1; _d.subVectors(f.A, f.hj); let d = _d.length();
      if (d > near) { // the knee never snaps straight: a free leg stays softly bent, a standing one gets its last bit of reach from the heel lifting
        const L = near + (far - near) * (1 - Math.exp((near - d) / (far - near))); _f.copy(_d).multiplyScalar(L / d).add(f.hj); if (g > 0.01) { _t.subVectors(f.T, f.A).normalize(); _v.subVectors(f.T, _f).normalize(); _q2.setFromUnitVectors(_t, _v); if (g < 0.99) _q2.slerp(_qi, 1 - g); f.qf.premultiply(_q2); } f.A.copy(_f); _d.subVectors(f.A, f.hj); d = _d.length();
      }
      d = Math.max(d, Math.abs(f.l1 - f.l2) + 0.02 * this.leg); _d.normalize(); const old = _t.subVectors(f.ank, f.hj).normalize(); _q3.setFromUnitVectors(old, _d);
      const pole = _v.set(0, 0, m0).applyQuaternion(f.qu).applyQuaternion(_q3); pole.addScaledVector(_d, -pole.dot(_d)); if (pole.lengthSq() < 1e-8) pole.set(0, 0, m0); pole.normalize();
      const a = (f.l1 * f.l1 - f.l2 * f.l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, f.l1 * f.l1 - a * a)); const kn = _k.copy(f.hj).addScaledVector(_d, a).addScaledVector(pole, h);
      _f.subVectors(kn, f.hj).normalize(); _t.copy(f.d1).applyQuaternion(f.qu); f.qu.premultiply(_q2.setFromUnitVectors(_t, _f)); _f.subVectors(f.A, kn).normalize(); _t.copy(f.d2).applyQuaternion(f.ql); f.ql.premultiply(_q2.setFromUnitVectors(_t, _f));
      put(f.s + 'UpperLeg', _q2.copy(Qh).invert().multiply(f.qu)); put(f.s + 'LowerLeg', _q2.copy(f.qu).invert().multiply(f.ql)); put(f.s + 'Foot', _q2.copy(f.ql).invert().multiply(f.qf)); if (ch.bones[f.s + 'Toes']) put(f.s + 'Toes', _q2.copy(f.qf).invert().multiply(f.qt));
    }
  }
}
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q1 = Q(), _q2 = Q(), _q3 = Q(), _p = V(), _f = V(), _d = V(), _t = V(), _v = V(), _k = V(), _up = new THREE.Vector3(0, 1, 0), _qi = Q();
