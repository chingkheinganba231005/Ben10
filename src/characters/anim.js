// Motion-capture animation runtime.
// Clips come from Quaternius' Universal Animation Library (CC0), retargeted offline by tools/retarget.py into
// world-space rotation deltas from the T-pose. Each character converts them to local rotations for its own
// VRM skeleton, then layers (locomotion blend, poses, one-shots) are mixed with normalized-lerp.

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

export class AnimLibrary {
  static async load(base = './assets/anim/') {
    const [h, buf] = await Promise.all([
      fetch(base + 'ual.json').then((r) => r.json()),
      fetch(base + 'ual.bin').then((r) => r.arrayBuffer()),
    ]);
    return new AnimLibrary(h, buf);
  }
  constructor(h, buf) {
    this.fps = h.fps; this.bones = h.bones; this.nb = h.bones.length;
    this.clips = {};
    for (const [name, c] of Object.entries(h.clips)) {
      this.clips[name] = { name, frames: c.frames, dur: c.dur, speed: c.speed, lfoot: c.lfoot,
        q: new Int16Array(buf, c.q, c.frames * this.nb * 4), h: new Int16Array(buf, c.h, c.frames * 3) };
    }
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
    const c = this.lib.clips[name], nb = this.nb, F = c.frames, src = c.q;
    const q = new Float32Array(F * nb * 4), h = new Float32Array(F * 3);
    const s = this.isVRM0 ? -1 : 1;
    const D = new Float32Array(nb * 4);
    for (let f = 0; f < F; f++) {
      const o = f * nb * 4;
      for (let i = 0; i < nb; i++) {
        let x = src[o + i * 4], y = src[o + i * 4 + 1], z = src[o + i * 4 + 2], w = src[o + i * 4 + 3];
        const n = 1 / (Math.hypot(x, y, z, w) || 1);
        D[i * 4] = x * n; D[i * 4 + 1] = y * n; D[i * 4 + 2] = z * n; D[i * 4 + 3] = w * n;
      }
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
