// Motion-capture animation runtime.
// Core clips come from Quaternius' Universal Animation Library (CC0), retargeted offline by tools/retarget.py into
// world-space rotation deltas from the T-pose. More motion capture (Bandai Namco Research, CMU) is converted to the
// same format by tools/anim/ and split into banks that load on demand (lib.loadBank / lib.need). Each character
// converts the deltas to local rotations for its own VRM skeleton, then layers (locomotion blend, poses,
// one-shots) are mixed with normalized-lerp.

// Standard VRM humanoid parent chain (used to find the nearest existing ancestor of each bone).
const PARENT = {
  hips: null, spine: 'hips', chest: 'spine', upperChest: 'chest', neck: 'upperChest', head: 'neck',
  leftUpperLeg: 'hips', leftLowerLeg: 'leftUpperLeg', leftFoot: 'leftLowerLeg', leftToes: 'leftFoot',
  rightUpperLeg: 'hips', rightLowerLeg: 'rightUpperLeg', rightFoot: 'rightLowerLeg', rightToes: 'rightFoot',
};
for (const s of ['left', 'right']) {
  Object.assign(PARENT, {
    [s + 'Shoulder']: 'upperChest', [s + 'UpperArm']: s + 'Shoulder', [s + 'LowerArm']: s + 'UpperArm', [s + 'Hand']: s + 'LowerArm',
    [s + 'ThumbMetacarpal']: s + 'Hand', [s + 'ThumbProximal']: s + 'ThumbMetacarpal', [s + 'ThumbDistal']: s + 'ThumbProximal',
  });
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    Object.assign(PARENT, { [s + f + 'Proximal']: s + 'Hand', [s + f + 'Intermediate']: s + f + 'Proximal', [s + f + 'Distal']: s + f + 'Intermediate' });
  }
}

export const UPPER_BODY = (b) => !/(hips|Leg|Foot|Toes)/.test(b);

const FINGER = (b) => /Thumb|Index|Middle|Ring|Little/.test(b);
const qmul = (a, i, b, j, o, k) => { // o[k] = a[i] * b[j] (x, y, z, w)
  const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3];
  o[k] = aw * bx + ax * bw + ay * bz - az * by; o[k + 1] = aw * by - ax * bz + ay * bw + az * bx;
  o[k + 2] = aw * bz + ax * by - ay * bx + az * bw; o[k + 3] = aw * bw - ax * bx - ay * by - az * bz;
};

// Some motion-capture suits put the collarbones in the wrong place for a whole session (degrees up, degrees forward while
// the arms hang): CMU's sit in a permanent shrug, one of Bandai's performers is pulled back. Clips from them get their
// collarbones turned back to neutral; the arms keep their direction, only the shoulder under them moves.
const SHRUG = { cmu: [21, 0], bandai2: [-4.5, -16] };
const levels = {};
function levelOf(src) {
  if (levels[src] !== undefined) return levels[src]; const a = SHRUG[src]; if (!a) return (levels[src] = null);
  const u = (a[0] * Math.PI) / 180, f = (a[1] * Math.PI) / 180, d = [Math.cos(u) * Math.cos(f), Math.sin(u), Math.cos(u) * Math.sin(f)];
  return (levels[src] = [1, -1].map((x) => { // shortest turn taking (x d0, d1, d2) to (x, 0, 0)
    const q = [0, d[2] * x, -d[1] * x, 1 + d[0]], n = Math.hypot(...q); return Float32Array.from(q, (v) => v / n);
  }));
}

export class AnimLibrary {
  static async load(base = './assets/anim/') {
    const [h, buf] = await Promise.all([
      fetch(base + 'ual.json').then((r) => r.json()),
      fetch(base + 'ual.bin').then((r) => r.arrayBuffer()),
    ]);
    const lib = new AnimLibrary(h, buf);
    lib.base = base;
    return lib;
  }
  constructor(h, buf) {
    this.fps = h.fps; this.bones = h.bones; this.nb = h.bones.length;
    this.clips = {};
    this.banks = new Map(); // name -> Promise of the clip names it added
    for (const [name, c] of Object.entries(h.clips)) {
      this.clips[name] = { name, frames: c.frames, dur: c.dur, speed: c.speed, lfoot: c.lfoot,
        q: new Int16Array(buf, c.q, c.frames * this.nb * 4), h: new Int16Array(buf, c.h, c.frames * 3) };
    }
    const idx = new Map(this.bones.map((b, i) => [b, i]));
    this.parentFull = this.bones.map((b) => (PARENT[b] ? idx.get(PARENT[b]) : -1));
    // relaxed hand: finger rotations relative to the hand in the Quaternius idle; motion-capture banks have no
    // finger data, so their fingers take this shape instead of poking out straight
    this.relaxed = new Float32Array(this.nb * 4);
    const idle = this.clips.Idle_Loop;
    for (let i = 0; i < this.nb; i++) {
      this.relaxed[i * 4 + 3] = 1;
      const p = this.parentFull[i];
      if (!idle || p < 0 || !FINGER(this.bones[i])) continue;
      const inv = [-idle.q[p * 4], -idle.q[p * 4 + 1], -idle.q[p * 4 + 2], idle.q[p * 4 + 3]];
      qmul(inv, 0, idle.q, i * 4, this.relaxed, i * 4);
      const n = Math.hypot(this.relaxed[i * 4], this.relaxed[i * 4 + 1], this.relaxed[i * 4 + 2], this.relaxed[i * 4 + 3]);
      for (let k = 0; k < 4; k++) this.relaxed[i * 4 + k] /= n;
    }
  }

  /** Index of the extra motion-capture banks (public/assets/anim/banks.json): per clip its bank, byte offsets and metadata. */
  catalog() {
    if (!this._catalog) {
      this._catalog = fetch((this.base || './assets/anim/') + 'banks.json').then((r) => r.json()).then((cat) => {
        const idx = new Map(this.bones.map((b, i) => [b, i]));
        for (const bank of Object.values(cat.banks)) { // library bone -> column in the bank (-1: rebuilt from its parent)
          bank.map = new Int16Array(this.nb).fill(-1);
          bank.bones.forEach((b, k) => { if (idx.has(b)) bank.map[idx.get(b)] = k; });
        }
        this.where = new Map();
        for (const [name, bank] of Object.entries(cat.banks)) for (const c of Object.keys(bank.clips)) this.where.set(c, name);
        return cat;
      });
      this._catalog.catch(() => { this._catalog = null; });
    }
    return this._catalog;
  }

  _add(name, bankName, bank, buf, base) {
    if (this.clips[name]) return;
    const c = bank.clips[name], nbc = bank.bones.length;
    this.clips[name] = { ...c, name, bank: bankName, map: bank.map, nbc,
      q: new Int16Array(buf, c.q - base, c.frames * nbc * 4), h: new Int16Array(buf, c.h - base, c.frames * 3) };
  }

  /** Load a small pack with its own index (e.g. 'acting': gestures, idles and reactions cut by tools/anim/build_acting.py). */
  loadPack(pack) {
    if (this.banks.has(pack)) return this.banks.get(pack);
    const at = (this.base || './assets/anim/') + pack, idx = new Map(this.bones.map((b, i) => [b, i]));
    const p = Promise.all([fetch(at + '.json').then((r) => r.json()), fetch(at + '.bin').then((r) => r.arrayBuffer())]).then(([cat, buf]) => {
      const names = []; for (const [bn, bank] of Object.entries(cat.banks)) {
        bank.map = new Int16Array(this.nb).fill(-1); bank.bones.forEach((b, k) => { if (idx.has(b)) bank.map[idx.get(b)] = k; });
        for (const n of Object.keys(bank.clips)) { this._add(n, bn, bank, buf, 0); names.push(n); }
      } return names;
    });
    this.banks.set(pack, p); p.catch(() => this.banks.delete(pack)); return p;
  }

  /** Load one whole bank (e.g. 'loops', 'bn_acting'). Resolves to its clip names. */
  loadBank(bankName) {
    if (this.banks.has(bankName)) return this.banks.get(bankName);
    const p = this.catalog().then(async (cat) => {
      const bank = cat.banks[bankName]; if (!bank) throw new Error('unknown animation bank ' + bankName);
      const buf = await fetch(`${this.base || './assets/anim/'}${bankName}.bin`).then((r) => r.arrayBuffer());
      for (const name of Object.keys(bank.clips)) this._add(name, bankName, bank, buf, 0);
      return Object.keys(bank.clips);
    });
    this.banks.set(bankName, p);
    p.catch(() => this.banks.delete(bankName));
    return p;
  }

  /** Load single clips by name, fetching only their bytes (HTTP range); a server without ranges sends the whole bank. */
  async need(...names) {
    const missing = names.flat().filter((n) => n && !this.clips[n]);
    if (!missing.length) return;
    const cat = await this.catalog();
    this._pending ||= new Map();
    await Promise.all(missing.map((name) => {
      if (this.clips[name]) return null;
      if (this._pending.has(name)) return this._pending.get(name);
      const bankName = this.where.get(name);
      if (!bankName) { console.warn('unknown animation clip', name); return null; }
      const bank = cat.banks[bankName], c = bank.clips[name];
      if (this.banks.has(bankName)) return this.banks.get(bankName);
      const start = c.q, end = c.h + c.frames * 6; // q block, then h block
      const p = fetch(`${this.base || './assets/anim/'}${bankName}.bin`, { headers: { Range: `bytes=${start}-${end - 1}` } })
        .then(async (r) => {
          const buf = await r.arrayBuffer();
          if (r.status === 206) this._add(name, bankName, bank, buf, start);
          else { // whole file came back: keep every clip of the bank
            for (const n of Object.keys(bank.clips)) this._add(n, bankName, bank, buf, 0);
            this.banks.set(bankName, Promise.resolve(Object.keys(bank.clips)));
          }
        })
        .finally(() => this._pending.delete(name));
      this._pending.set(name, p);
      return p;
    }));
  }

  /** World deltas (normalized) of frame f into D [nb*4], filling bones the clip doesn't store. */
  frameDeltas(c, f, D) {
    const nb = this.nb, src = c.q;
    if (!c.map) {
      const o = f * nb * 4;
      for (let i = 0; i < nb; i++) {
        const x = src[o + i * 4], y = src[o + i * 4 + 1], z = src[o + i * 4 + 2], w = src[o + i * 4 + 3];
        const n = 1 / (Math.hypot(x, y, z, w) || 1);
        D[i * 4] = x * n; D[i * 4 + 1] = y * n; D[i * 4 + 2] = z * n; D[i * 4 + 3] = w * n;
      }
      return D;
    }
    const o = f * c.nbc * 4;
    for (let i = 0; i < nb; i++) { // bones are parents-first
      const col = c.map[i];
      if (col >= 0) {
        const x = src[o + col * 4], y = src[o + col * 4 + 1], z = src[o + col * 4 + 2], w = src[o + col * 4 + 3];
        const n = 1 / (Math.hypot(x, y, z, w) || 1);
        D[i * 4] = x * n; D[i * 4 + 1] = y * n; D[i * 4 + 2] = z * n; D[i * 4 + 3] = w * n;
      } else {
        const p = this.parentFull[i];
        if (p < 0) { D[i * 4] = D[i * 4 + 1] = D[i * 4 + 2] = 0; D[i * 4 + 3] = 1; }
        else if (FINGER(this.bones[i])) qmul(D, p * 4, this.relaxed, i * 4, D, i * 4);
        else for (let k = 0; k < 4; k++) D[i * 4 + k] = D[p * 4 + k];
      }
    }
    const lv = levelOf(c.src);
    if (lv) for (let k = 0; k < 2; k++) { // D' = chest * level * chest^-1 * D
      const i = (this._sh ||= ['leftShoulder', 'rightShoulder'].map((b) => this.bones.indexOf(b)))[k], u = this.parentFull[i], t = (this._shT ||= new Float32Array(12)); if (i < 0 || u < 0) continue;
      t[0] = -D[u * 4]; t[1] = -D[u * 4 + 1]; t[2] = -D[u * 4 + 2]; t[3] = D[u * 4 + 3]; qmul(t, 0, D, i * 4, t, 4); qmul(lv[k], 0, t, 4, t, 8); qmul(D, u * 4, t, 8, D, i * 4);
    }
    return D;
  }
}

/** A full-body pose: one quaternion per library bone + hips offset (fraction of hip height). */
export class Pose {
  constructor(nb) { this.q = new Float32Array(nb * 4); this.h = new Float32Array(3); for (let i = 0; i < nb; i++) this.q[i * 4 + 3] = 1; }
  copy(p) { this.q.set(p.q); this.h.set(p.h); return this; }
}

/** Per-character view of the library (local rotations for this skeleton, cached per clip). */
export class AnimRig {
  constructor(lib, hasBone, isVRM0) {
    this.lib = lib; this.nb = lib.nb; this.isVRM0 = isVRM0;
    const idx = new Map(lib.bones.map((b, i) => [b, i]));
    this.present = lib.bones.map((b) => hasBone(b));
    this.parentIdx = lib.bones.map((b) => {
      let p = PARENT[b];
      while (p && !hasBone(p)) p = PARENT[p];
      return p ? idx.get(p) : -1;
    });
    this.index = idx;
    this.cache = new Map();
    this.fingerK = 1; this.fingerMask = lib.bones.map((b) => /Thumb|Index|Middle|Ring|Little/.test(b));
  }

  has(name) { return !!this.lib.clips[name]; }
  clip(name) { return this.lib.clips[name]; }

  _local(name) {
    let L = this.cache.get(name);
    if (L) return L;
    const c = this.lib.clips[name], nb = this.nb, F = c.frames;
    const q = new Float32Array(F * nb * 4), h = new Float32Array(F * 3);
    const s = this.isVRM0 ? -1 : 1;
    const D = new Float32Array(nb * 4);
    for (let f = 0; f < F; f++) {
      const o = f * nb * 4;
      this.lib.frameDeltas(c, f, D);
      for (let i = 0; i < nb; i++) {
        const p = this.parentIdx[i];
        let x = D[i * 4], y = D[i * 4 + 1], z = D[i * 4 + 2], w = D[i * 4 + 3];
        if (p >= 0) { // conj(Dp) * Di
          const px = -D[p * 4], py = -D[p * 4 + 1], pz = -D[p * 4 + 2], pw = D[p * 4 + 3];
          const nx = pw * x + px * w + py * z - pz * y;
          const ny = pw * y - px * z + py * w + pz * x;
          const nz = pw * z + px * y - py * x + pz * w;
          const nw = pw * w - px * x - py * y - pz * z;
          x = nx; y = ny; z = nz; w = nw;
        }
        if (this.fingerMask && this.fingerMask[i]) { // mocap fingers relaxed (clips clench them for these hands)
          if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
          const k = this.fingerK; x *= k; y *= k; z *= k; w = w * k + (1 - k);
          const nn = 1 / Math.hypot(x, y, z, w); x *= nn; y *= nn; z *= nn; w *= nn;
        }
        q[o + i * 4] = x * s; q[o + i * 4 + 1] = y; q[o + i * 4 + 2] = z * s; q[o + i * 4 + 3] = w;
      }
      h[f * 3] = (c.h[f * 3] / 8192) * s; h[f * 3 + 1] = c.h[f * 3 + 1] / 8192; h[f * 3 + 2] = (c.h[f * 3 + 2] / 8192) * s;
    }
    L = { q, h, F, dur: c.dur, fps: this.lib.fps };
    this.cache.set(name, L);
    return L;
  }

  /** Sample clip `name` at time t (seconds) into `out`. */
  sample(name, t, out, loop = true) {
    const L = this._local(name), nb = this.nb;
    let tt = loop ? ((t % L.dur) + L.dur) % L.dur : Math.min(Math.max(t, 0), L.dur);
    const f = Math.min(tt * L.fps, L.F - 1.0001);
    const i0 = Math.floor(f), k = f - i0, i1 = Math.min(i0 + 1, L.F - 1);
    const a = i0 * nb * 4, b = i1 * nb * 4, q = L.q, o = out.q;
    for (let i = 0; i < nb * 4; i += 4) {
      let bx = q[b + i], by = q[b + i + 1], bz = q[b + i + 2], bw = q[b + i + 3];
      const ax = q[a + i], ay = q[a + i + 1], az = q[a + i + 2], aw = q[a + i + 3];
      if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
      const x = ax + (bx - ax) * k, y = ay + (by - ay) * k, z = az + (bz - az) * k, w = aw + (bw - aw) * k;
      const n = 1 / Math.hypot(x, y, z, w);
      o[i] = x * n; o[i + 1] = y * n; o[i + 2] = z * n; o[i + 3] = w * n;
    }
    for (let j = 0; j < 3; j++) out.h[j] = L.h[i0 * 3 + j] + (L.h[i1 * 3 + j] - L.h[i0 * 3 + j]) * k;
    return out;
  }
}

/** dst = nlerp(dst, src, w), optionally only for bones where mask[i] is true. */
export function blendPose(dst, src, w, mask = null, hips = true) {
  if (w <= 0) return dst;
  if (w >= 1 && !mask) return dst.copy(src);
  const d = dst.q, s = src.q, n = d.length / 4;
  for (let i = 0; i < n; i++) {
    if (mask && !mask[i]) continue;
    const j = i * 4;
    let sx = s[j], sy = s[j + 1], sz = s[j + 2], sw = s[j + 3];
    if (d[j] * sx + d[j + 1] * sy + d[j + 2] * sz + d[j + 3] * sw < 0) { sx = -sx; sy = -sy; sz = -sz; sw = -sw; }
    const x = d[j] + (sx - d[j]) * w, y = d[j + 1] + (sy - d[j + 1]) * w, z = d[j + 2] + (sz - d[j + 2]) * w, ww = d[j + 3] + (sw - d[j + 3]) * w;
    const k = 1 / Math.hypot(x, y, z, ww);
    d[j] = x * k; d[j + 1] = y * k; d[j + 2] = z * k; d[j + 3] = ww * k;
  }
  if (hips) for (let j = 0; j < 3; j++) dst.h[j] += (src.h[j] - dst.h[j]) * w;
  return dst;
}
