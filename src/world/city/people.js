// The people of the city: seven heads and five outfits (reduced from CC0 VRoid samples by tools/city/people), any number of
// colours, all drawn as one batch. Every person owns a row of a small float texture: their bones for this frame (already in
// city space) and their colours. Poses are mixed on the CPU from real motion capture, so clips can cross-fade, heads can
// turn and a ragdoll can take over at any moment. City coordinates throughout (the mesh sits in the city's group).
import * as THREE from 'three';
import { cityLit } from './shade.js';

const NB = 22, SLOTS = 25, W = 96, COL = 75; // bones, bones + (hand, back, skull), texture width, first colour texel
export const B = { hips: 0, spine: 1, chest: 2, upperChest: 3, neck: 4, head: 5, lShoulder: 6, lUpperArm: 7, lLowerArm: 8, lHand: 9, lUpperLeg: 10, lLowerLeg: 11, lFoot: 12, lToes: 13, rShoulder: 14, rUpperArm: 15, rLowerArm: 16, rHand: 17, rUpperLeg: 18, rLowerLeg: 19, rFoot: 20, rToes: 21 };
export const PAR = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 0, 10, 11, 12, 3, 14, 15, 16, 0, 18, 19, 20];
const UPPER = new Uint8Array(NB).fill(1); for (const i of [0, 10, 11, 12, 13, 18, 19, 20, 21]) UPPER[i] = 0;
/** Which bones a gesture takes over: everything above the hips, the arms and the head, or the right arm alone. */
const only = (...b) => { const m = new Uint8Array(NB); for (const i of b) m[i] = 1; return m; };
export const MASK = { upper: UPPER, arms: only(4, 5, 6, 7, 8, 9, 14, 15, 16, 17), right: only(14, 15, 16, 17) };
const SKULL = [0, .105, -.004], SKULL_R = [.106, .108, .114]; // from the head joint; the same for all heads
const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

// ------------------------------------------------------------ wardrobe
export const SKIN = ['#ffe3d0', '#fbd5bb', '#f3c5a3', '#e8b08a', '#d29a72', '#b57b54', '#8f5b3c', '#6d432c'].map(hex);
const HAIR = ['#1d1a1e', '#2b2224', '#3d2b22', '#553a28', '#74502f', '#a5743c', '#d3a95e', '#7d3522', '#8f8b88', '#d8d4cc'].map(hex);
const FUN = ['#3f6f86', '#a8506a', '#6b5a95', '#c96f3f'].map(hex);
const TOPS = ['#f1ece0', '#d9d4c6', '#8d9296', '#3c4248', '#26303f', '#39577a', '#6f93ab', '#2f5e5a', '#5b7350', '#8d8f55', '#d9a441', '#c8743a', '#a8432f', '#7b2f3a', '#b9798a', '#8a7aa5', '#6a4a35', '#e0c7a0', '#4a7fa0', '#c9584f'].map(hex);
const SHIRTS = ['#f4f1e8', '#e3e6e6', '#bcd0dd', '#e8d9bd', '#d6b9b2', '#5d6a76', '#2f3a48'].map(hex);
const BOTS = ['#2f3b50', '#3c4e69', '#566a84', '#8296a8', '#24262b', '#3b3a3c', '#6b6156', '#a08d6b', '#c4b291', '#4d5340', '#5a4034'].map(hex);
const SHOES = ['#2a2523', '#4b382b', '#e9e6de', '#7b2f2a', '#3d4650', '#8a6a48', '#c9c4b8'].map(hex);
const BAGS = ['#3a3f46', '#7a4a2f', '#8c3b32', '#48604f', '#c19a5b', '#2d4a66'].map(hex);

const VS_PARS = /* glsl */`
attribute vec4 aSkin, aWgt; uniform highp sampler2D uPal; varying vec3 vTA, vTB; vec3 pPos, pNrm;
#define PAL(x) texelFetch(uPal, ivec2(x, pRow), 0)
void personVertex(int pRow) {
  int code = int(aSkin.w + 0.5), part = code & 7; vec3 p = position * 6.25e-5; ivec3 b = ivec3(aSkin.xyz + 0.5) * 3; vec3 w = aWgt.xyz; w /= max(w.x + w.y + w.z, 1e-3);
  vec4 nk = PAL(${COL + 8});
  if (code >= 8) { // the head is modelled around the neck joint
    p += nk.xyz;
    if (part == 2 && nk.w > 0.0) { vec3 c = PAL(${COL + 9}).xyz, R = PAL(${COL + 10}).xyz, d = (p - c) / R; float l = length(d), k = smoothstep(-0.12, 0.2, d.y / max(l, 1e-3)); p = c + d * R * mix(1.0, min(1.0, nk.w / l), k); } // hair flattened under a hat
  }
  vec4 r0 = PAL(b.x) * w.x, r1 = PAL(b.x + 1) * w.x, r2 = PAL(b.x + 2) * w.x;
  if (w.y > 0.002) { r0 += PAL(b.y) * w.y; r1 += PAL(b.y + 1) * w.y; r2 += PAL(b.y + 2) * w.y; }
  if (w.z > 0.002) { r0 += PAL(b.z) * w.z; r1 += PAL(b.z + 1) * w.z; r2 += PAL(b.z + 2) * w.z; }
  vec4 q = vec4(p, 1.0); pPos = vec3(dot(r0, q), dot(r1, q), dot(r2, q)); pNrm = normalize(vec3(dot(r0.xyz, normal), dot(r1.xyz, normal), dot(r2.xyz, normal)));
  #ifndef DEPTH_PACKING
  const float K = 1.915; // the atlas is neutral at 0.75 (sRGB)
  vec3 skin = PAL(${COL}).rgb * K; vTB = vec3(1.0); vTA = skin;
  if (part == 0) vTB = PAL(${COL + 6}).rgb * K; else if (part == 2) { vTA = PAL(${COL + 1}).rgb * K; vTB = PAL(${COL + 2}).rgb * K; } else if (part == 3) { vTA = PAL(${COL + 3}).rgb * K; vTB = PAL(${COL + 4}).rgb * K; }
  else if (part == 4) { vTA = PAL(${COL + 5}).rgb * K; vTB = vTA * 0.35; } else if (part == 5) { vTA = PAL(${COL + 6}).rgb * K; vTB = vTA * 0.5; } else if (part == 6) vTA = PAL(${COL + 7}).rgb; else if (part == 7) vTA = vec3(0.022);
  #endif
}`;
const patchVertex = (sh) => {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VS_PARS}`)
    .replace('#include <batching_vertex>', '#include <batching_vertex>\npersonVertex(int(batchingMatrix[0][1] + 0.5)); batchingMatrix[0][1] = 0.0;')
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = pNrm;').replace('#include <begin_vertex>', 'vec3 transformed = pPos;');
};

// ------------------------------------------------------------ little things people wear and carry
const LATHE = (pts, seg = 14) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg), BOX = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const TUBE = (pts, r, n = 10, s = 5) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), n, r, s);
/** name: [bone slot, [[geometry, part], …]] — slot 22 = right hand, 23 = back, 24 = skull (unit = the skull's radius) */
const EXTRAS = {
  cap: [24, () => [[LATHE([[1.05, .02], [1.10, .05], [1.09, .3], [1.0, .62], [.76, .9], [.42, 1.07], [0, 1.12]], 18), 6], [new THREE.CylinderGeometry(.92, .95, .045, 16, 1, false, -1.1, 2.2).scale(1, 1, .95).rotateX(.16).translate(0, .06, .72), 6], [LATHE([[.09, 1.09], [.07, 1.14], [0, 1.16]], 6), 6]]],
  beanie: [24, () => [[LATHE([[1.07, .0], [1.13, .04], [1.14, .26], [1.09, .30]], 18).rotateX(-.1), 6], [LATHE([[1.09, .28], [1.05, .56], [.86, .9], [.5, 1.14], [0, 1.22]], 18).rotateX(-.1), 6]]],
  glasses: [24, () => [...[-1, 1].map((s) => [new THREE.TorusGeometry(.74, .062, 4, 18).scale(1.06, .92, 1).rotateY(s * .22).translate(s * 1.0, -.02, .42), 7]), [BOX(.42, .09, .08, 0, .12, .56), 7], ...[-1, 1].map((s) => [BOX(.06, .12, 2.5, 0, 0, -1.25).rotateY(-s * .12).translate(s * 1.76, .16, .26), 7])].map(([g, m]) => [g.scale(.5, .5, .5), m])],
  phones: [24, () => [[new THREE.TorusGeometry(1.12, .06, 5, 16, Math.PI), 7], ...[-1, 1].map((s) => [new THREE.CylinderGeometry(.34, .34, .22, 12).rotateZ(Math.PI / 2).translate(s * 1.08, -.12, 0), 6])]],
  pack: [23, () => [[new THREE.CapsuleGeometry(.12, .16, 3, 10).scale(1.12, 1, .62).translate(0, -.08, -.17), 6], [new THREE.CapsuleGeometry(.08, .07, 3, 8).scale(1.1, 1, .5).translate(0, -.17, -.245), 6], ...[-1, 1].map((s) => [TUBE([[s * .085, .06, -.12], [s * .095, .135, -.02], [s * .10, .10, .085], [s * .115, -.04, .105], [s * .135, -.16, .02], [s * .115, -.2, -.1]], .013, 12, 4), 6])]],
  sling: [23, () => [[TUBE([[-.13, -.30, .03], [-.08, -.12, .125], [.05, .06, .10], [.115, .125, -.01], [.05, .04, -.12], [-.09, -.14, -.12], [-.15, -.30, -.03]], .011, 18, 4), 6], [new THREE.CapsuleGeometry(.09, .1, 3, 8).rotateZ(Math.PI / 2).scale(.55, .95, 1).rotateY(Math.PI / 2).translate(-.205, -.36, 0), 6]]],
  phone: [22, () => [[BOX(.012, .145, .072, .03, -.03, .035), 7]]],
  call: [22, () => [[BOX(.145, .012, .07, .012, -.004, .004), 7]]],
  cup: [22, () => [[LATHE([[0, -.05], [.027, -.05], [.037, .06], [.04, .065], [.04, .075], [0, .08]], 10).translate(.035, -.05, .03), 6]]],
  tote: [22, () => [[BOX(.30, .30, .10, 0, -.40, 0), 6], [TUBE([[-.08, -.25, .03], [-.05, -.1, .015], [0, -.055, 0], [.05, -.1, .015], [.08, -.25, .03]], .006, 10, 4), 6]]],
  case: [22, () => [[BOX(.40, .28, .09, 0, -.24, 0).rotateY(Math.PI / 2), 6], [TUBE([[0, -.1, -.07], [0, -.055, -.045], [0, -.055, .045], [0, -.1, .07]], .009, 8, 4), 7]]],
};
function extraGeometry(name, white) {
  const [slot, make] = EXTRAS[name], P = [], N = [], I = []; let v = 0; const code = [];
  for (const [g0, part] of make()) { const g = g0.index ? g0 : g0, p = g.attributes.position, n = g.attributes.normal, ix = g.index; for (let i = 0; i < p.count; i++) { P.push(Math.round(p.getX(i) * 16000), Math.round(p.getY(i) * 16000), Math.round(p.getZ(i) * 16000), 0); N.push(Math.round(n.getX(i) * 127), Math.round(n.getY(i) * 127), Math.round(n.getZ(i) * 127), 0); code.push(part); } for (let i = 0; i < ix.count; i++) I.push(ix.getX(i) + v); v += p.count; }
  const g = new THREE.BufferGeometry(), S = new Uint8Array(v * 4), Wt = new Uint8Array(v * 4), U = new Uint16Array(v * 2); for (let i = 0; i < v; i++) { S[i * 4] = slot; S[i * 4 + 3] = code[i]; Wt[i * 4] = 255; U[i * 2] = white[0] * 65535; U[i * 2 + 1] = white[1] * 65535; }
  g.setAttribute('position', new THREE.BufferAttribute(new Int16Array(P), 4)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(N), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2, true)); g.setAttribute('aSkin', new THREE.BufferAttribute(S, 4)); g.setAttribute('aWgt', new THREE.BufferAttribute(Wt, 4, true)); g.setIndex(I); return g;
}

// ------------------------------------------------------------ clips
/** Motion for 22 bones: world rotations from the T-pose, hips offset in hip heights. */
export class Clips {
  constructor(h, buf) {
    this.walk = h.walk; this.run = h.run; this.stand = h.stand; this.all = {};
    for (const [name, c] of Object.entries(h.clips)) {
      const q = new Int16Array(buf, c.q, c.n * NB * 4), Q = new Float32Array(c.n * NB * 4), p = new Int16Array(buf, c.h, c.n * 3), H = new Float32Array(c.n * 3);
      for (let i = 0; i < Q.length; i += 4) { const l = 1 / (Math.hypot(q[i], q[i + 1], q[i + 2], q[i + 3]) || 1); for (let k = 0; k < 4; k++) Q[i + k] = q[i + k] * l; } for (let i = 0; i < H.length; i++) H[i] = p[i] / 8192;
      this.all[name] = { name, n: c.n, dur: c.dur, speed: c.speed, Q, H };
    }
  }
  /** Pose at time t (looping or clamped) into q [22*4], h [3]. */
  sample(c, t, loop, q, h) {
    let f = t / c.dur; f = loop ? f - Math.floor(f) : f < 0 ? 0 : f > 1 ? 1 : f; f *= c.n - 1; const i = Math.min(c.n - 2, Math.floor(f)), k = f - i, a = i * NB * 4, Q = c.Q, b = a + NB * 4;
    for (let o = 0; o < NB * 4; o += 4) { const s = Q[a + o] * Q[b + o] + Q[a + o + 1] * Q[b + o + 1] + Q[a + o + 2] * Q[b + o + 2] + Q[a + o + 3] * Q[b + o + 3] < 0 ? -k : k, j = 1 - k; q[o] = Q[a + o] * j + Q[b + o] * s; q[o + 1] = Q[a + o + 1] * j + Q[b + o + 1] * s; q[o + 2] = Q[a + o + 2] * j + Q[b + o + 2] * s; q[o + 3] = Q[a + o + 3] * j + Q[b + o + 3] * s; }
    for (let o = 0; o < 3; o++) h[o] = c.H[i * 3 + o] * (1 - k) + c.H[i * 3 + 3 + o] * k;
  }
}
const mix = (a, b, w, mask) => { for (let i = 0; i < NB; i++) { const m = mask ? mask[i] * w : w; if (!m) continue; const o = i * 4, s = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3] < 0 ? -m : m, j = 1 - m; a[o] = a[o] * j + b[o] * s; a[o + 1] = a[o + 1] * j + b[o + 1] * s; a[o + 2] = a[o + 2] * j + b[o + 2] * s; a[o + 3] = a[o + 3] * j + b[o + 3] * s; } };
/** Turn bone i (world space) by an axis-angle. */
const turn = (q, i, x, y, z, a) => { const s = Math.sin(a / 2), w = Math.cos(a / 2); x *= s; y *= s; z *= s; const o = i * 4, bx = q[o], by = q[o + 1], bz = q[o + 2], bw = q[o + 3]; q[o] = w * bx + x * bw + y * bz - z * by; q[o + 1] = w * by - x * bz + y * bw + z * bx; q[o + 2] = w * bz + x * by - y * bx + z * bw; q[o + 3] = w * bw - x * bx - y * by - z * bz; };

/** How far each joint is from the outside of the body, to rest a lying, crawling or crouching body on the ground. */
const FLESH = [.10, .10, .11, .10, .06, .09, .07, .05, .04, .03, .07, .055, .075, .02, .07, .05, .04, .03, .07, .055, .075, .02];
const _q = new Float32Array(NB * 4), _a = new Float32Array(NB * 4), _h = new Float32Array(3), _ha = new Float32Array(3), _m = new Float32Array(SLOTS * 9), _t = new Float32Array(SLOTS * 3);

/** One person: what they look like, and the pose they are in. */
export class Person {
  constructor(people, row) {
    this.P = people; this.row = row; this.on = false; this.x = this.y = this.z = 0; this.yaw = 0; this.s = 1; this.t = 0; this.lod = -1; this.ids = []; this.gy = 0; this.look = 0; this.lookP = 0; this.lean = 0; this.pitch = 0;
    this.base = null; this.bt = 0; this.rate = 1; this.prev = null; this.pt = 0; this.pRate = 1; this.fade = 1; this.fadeT = .3; this.over = null; this.ot = 0; this.ow = 0; this.overOn = false; this.loop = true; this.J = new Float32Array(NB * 3); this.bones = new Float32Array(NB * 7); this.hold = false;
  }
  /** Start a clip (cross-fading from the current one). keep: keep the phase, for one gait into another. */
  play(name, { fade = .28, loop = true, rate = 1, at = 0, keep = false } = {}) {
    const c = this.P.clips.all[name]; if (!c) return null; if (this.base === c && this.loop === loop && loop) { this.rate = rate; return c; }
    if (this.base && fade > 0) { this.prev = this.base; this.pt = this.bt; this.pLoop = this.loop; this.pRate = this.rate; this.fade = 0; this.fadeT = fade; } else { this.fade = 1; this.prev = null; }
    this.bt = keep && this.base ? this.bt / this.base.dur % 1 * c.dur : at * c.dur; this.base = c; this.loop = loop; this.rate = rate; return c;
  }
  get done() { return !this.loop && this.bt >= this.base.dur; }
  /** Something for the upper body only (phone, wave) on top of whatever the legs do; null puts the arms down again. */
  gesture(name, { loop = false, at = 0, mask = UPPER } = {}) { const c = name && this.P.clips.all[name]; if (c) { if (this.over && this.over !== c) this.ow *= .35; this.over = c; this.ot = at * c.dur; this.overOn = true; this.oLoop = loop; this.mask = mask; } else this.overOn = false; }
  /** Keep the bones as they are right now (world rotations and hip position, as a ragdoll left them) and fade them out over the clip that follows. */
  freeze(q, T, sec = .5) { const s = this.sq ||= new Float32Array(NB * 4), sh = this.sh ||= new Float32Array(3), H = this.J[1], c = Math.cos(-this.yaw / 2), n = Math.sin(-this.yaw / 2), dx = (T[0] - this.x) / this.s, dz = (T[2] - this.z) / this.s, k = Math.cos(this.yaw), m = Math.sin(this.yaw); for (let o = 0; o < NB * 4; o += 4) { const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3]; s[o] = c * x + n * z; s[o + 1] = c * y + n * w; s[o + 2] = c * z - n * x; s[o + 3] = c * w - n * y; } sh[0] = (k * dx - m * dz - this.J[0]) / H; sh[1] = ((T[1] - this.y) / this.s - H) / H; sh[2] = (m * dx + k * dz - this.J[2]) / H; this.sw = 1; this.sT = sec; }
  tick(dt) {
    this.bt += dt * this.rate; if (this.prev) { this.pt += dt * this.pRate; this.fade += dt / this.fadeT; if (this.fade >= 1) { this.fade = 1; this.prev = null; } }
    if (this.sw > 0) this.sw = Math.max(0, this.sw - dt / this.sT); if (this.over) { this.ot += dt; if (!this.oLoop && this.ot > this.over.dur - .25) this.overOn = false; this.ow += ((this.overOn ? 1 : 0) - this.ow) * Math.min(1, dt * 7); if (!this.overOn && this.ow < .01) { this.over = null; this.ow = 0; } }
  }
  /** Mix the clips and write the bones into the texture. dt > 0 lets the feet settle on the ground. */
  pose(dt) {
    const C = this.P.clips, q = _q, h = _h; C.sample(this.base, this.bt, this.loop, q, h);
    if (this.prev) { C.sample(this.prev, this.pt, this.pLoop, _a, _ha); const w = 1 - this.fade, k = w * w * (3 - 2 * w); mix(q, _a, k); for (let i = 0; i < 3; i++) h[i] += (_ha[i] - h[i]) * k; }
    if (this.over) { C.sample(this.over, this.ot, this.oLoop, _a, _ha); mix(q, _a, this.ow, this.mask); }
    if (this.sw > 0) { const w = this.sw * this.sw * (3 - 2 * this.sw); mix(q, this.sq, w); for (let i = 0; i < 3; i++) h[i] += (this.sh[i] - h[i]) * w; }
    if (this.arms && !this.free) { turn(q, 7, 0, 0, 1, this.arms); turn(q, 8, 0, 0, 1, this.arms * .6); turn(q, 9, 0, 0, 1, this.arms * .6); turn(q, 15, 0, 0, 1, -this.arms); turn(q, 16, 0, 0, 1, -this.arms * .6); turn(q, 17, 0, 0, 1, -this.arms * .6); }
    if (this.look || this.lookP) { const y = this.look, p = this.lookP; turn(q, 3, 0, 1, 0, y * .18); turn(q, 4, 0, 1, 0, y * .45); turn(q, 5, 1, 0, 0, p); turn(q, 5, 0, 1, 0, y * .95); }
    if (this.lean) for (let i = 0; i < NB; i++) if (UPPER[i]) turn(q, i, 0, 0, 1, this.lean * (i < 2 ? .5 : 1));
    for (let o = 0; o < NB * 4; o += 4) { const l = 1 / Math.sqrt(q[o] * q[o] + q[o + 1] * q[o + 1] + q[o + 2] * q[o + 2] + q[o + 3] * q[o + 3]); q[o] *= l; q[o + 1] *= l; q[o + 2] *= l; q[o + 3] *= l; }
    const J = this.J, H = J[1], s = this.s, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), M = _m, T = _t; let low = 9, rest = 9;
    for (let i = 0; i < NB; i++) {
      const o = i * 4, x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3], xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z, k = i * 9;
      const a0 = 1 - 2 * (yy + zz), a1 = 2 * (xy - wz), a2 = 2 * (xz + wy), b0 = 2 * (xy + wz), b1 = 1 - 2 * (xx + zz), b2 = 2 * (yz - wx), c0 = 2 * (xz - wy), c1 = 2 * (yz + wx), c2 = 1 - 2 * (xx + yy);
      M[k] = s * (cy * a0 + sy * c0); M[k + 1] = s * (cy * a1 + sy * c1); M[k + 2] = s * (cy * a2 + sy * c2); M[k + 3] = s * b0; M[k + 4] = s * b1; M[k + 5] = s * b2; M[k + 6] = s * (cy * c0 - sy * a0); M[k + 7] = s * (cy * c1 - sy * a1); M[k + 8] = s * (cy * c2 - sy * a2);
      const t = i * 3, p = PAR[i];
      if (p < 0) { const hx = J[0] + h[0] * H, hz = J[2] + h[2] * H; T[0] = s * (cy * hx + sy * hz); T[1] = s * (J[1] + h[1] * H); T[2] = s * (cy * hz - sy * hx); }
      else { const u = p * 9, v = p * 3, dx = J[t] - J[v], dy = J[t + 1] - J[v + 1], dz = J[t + 2] - J[v + 2]; T[t] = T[v] + M[u] * dx + M[u + 1] * dy + M[u + 2] * dz; T[t + 1] = T[v + 1] + M[u + 3] * dx + M[u + 4] * dy + M[u + 5] * dz; T[t + 2] = T[v + 2] + M[u + 6] * dx + M[u + 7] * dy + M[u + 8] * dz; if (i === 12 || i === 13 || i === 20 || i === 21) low = Math.min(low, T[t + 1] - J[t + 1] * s); }
      if (this.free) rest = Math.min(rest, T[i * 3 + 1] - FLESH[i] * s);
    }
    // the lower foot stands on the ground, whatever the clip's own proportions were
    const want = this.seat !== undefined && this.seat !== null ? this.seat - T[1] + .085 * s : this.afloat ? 0 : this.free ? -rest : -low; this.gy += (want - this.gy) * (dt > 0 ? Math.min(1, dt * 14) : 1); const oy = this.y + this.gy; for (let i = 0; i < NB; i++) { T[i * 3] += this.x; T[i * 3 + 1] += oy; T[i * 3 + 2] += this.z; }
    this._write(M, T);
  }
  /** The pose just worked out by pose(), in city space: rotations q [22*4] and joints T [22*3]. */
  world(q, T) { const c = Math.cos(this.yaw / 2), n = Math.sin(this.yaw / 2); for (let o = 0; o < NB * 4; o += 4) { const x = _q[o], y = _q[o + 1], z = _q[o + 2], w = _q[o + 3]; q[o] = c * x + n * z; q[o + 1] = c * y + n * w; q[o + 2] = c * z - n * x; q[o + 3] = c * w - n * y; } for (let i = 0; i < NB * 3; i++) T[i] = _t[i]; }
  /** Bones straight from a ragdoll: M = 3×3 rotations (row-major) × scale, T = joint positions, both 22 long. */
  _write(M, T) {
    const D = this.P.data, J = this.J, L = this.L; let o = this.row * W * 4;
    // things in the hand, on the back, on the head
    const slot = (n, b, x, y, z, k) => { const u = b * 9, v = n * 9; for (let i = 0; i < 9; i++) M[v + i] = M[u + i] * (k.length ? k[i % 3] : k); T[n * 3] = T[b * 3] + M[u] * x + M[u + 1] * y + M[u + 2] * z; T[n * 3 + 1] = T[b * 3 + 1] + M[u + 3] * x + M[u + 4] * y + M[u + 5] * z; T[n * 3 + 2] = T[b * 3 + 2] + M[u + 6] * x + M[u + 7] * y + M[u + 8] * z; };
    if (L.hand) this._grip(M, T, slot); if (L.back) slot(23, 3, 0, 0, 0, L.wide); if (L.head) slot(24, 5, L.skull[0], L.skull[1], L.skull[2], L.skullR);
    for (let i = 0; i < SLOTS; i++) { const k = i * 9, t = i * 3, x = i < NB ? J[t] : 0, y = i < NB ? J[t + 1] : 0, z = i < NB ? J[t + 2] : 0; for (let r = 0; r < 3; r++) { const a = M[k + r * 3], b = M[k + r * 3 + 1], c = M[k + r * 3 + 2]; D[o] = a; D[o + 1] = b; D[o + 2] = c; D[o + 3] = T[t + r] - a * x - b * y - c * z; o += 4; } }
    this.hx = T[15]; this.hy = T[16]; this.hz = T[17];
  }
  /** Bags hang straight down from the hand; a phone or a cup turns with it. */
  _grip(M, T, slot) {
    const L = this.L, t = (B.rHand) * 3; slot(22, B.rHand, -.075, -.02, 0, 1);
    if (L.hang) { const s = this.s, c = Math.cos(this.yaw), n = Math.sin(this.yaw), v = 22 * 9; M.set([c * s, 0, n * s, 0, s, 0, -n * s, 0, c * s], v); T[66] += 0; T[67] += 0; } else if (L.up) { const s = this.s, u = B.rLowerArm * 9, v = 22 * 9, dx = -M[u], dz = -M[u + 6], l = Math.hypot(dx, dz) || 1; M.set([dz / l * s, 0, dx / l * s, 0, s, 0, -dx / l * s, 0, dz / l * s], v); } void t;
  }
}

/** Everybody: geometry, textures and the batch. */
export class People {
  constructor(max = 64) { this.max = max; this.list = []; this.data = new Float32Array(max * W * 4); }
  static async load(base = './assets/city/', max = 64, manager) {
    const P = new People(max), img = (n) => new THREE.ImageLoader(manager).loadAsync(base + n), get = (n) => fetch(base + n);
    const [h, bin, ah, ab, d, m] = await Promise.all([get('people.json').then((r) => r.json()), get('people.bin').then((r) => r.arrayBuffer()), get('people_anim.json').then((r) => r.json()), get('people_anim.bin').then((r) => r.arrayBuffer()), img('people_d.webp'), img('people_m.webp')]);
    P.clips = new Clips(ah, ab); P._texture(d, m); P._build(h, bin); return P;
  }
  /** Colour and tint mask come as two pictures; joined here so nothing premultiplies the alpha. */
  _texture(d, m) {
    const c = document.createElement('canvas'), W_ = c.width = d.width, H_ = c.height = d.height, x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0); const a = x.getImageData(0, 0, W_, H_).data; x.drawImage(d, 0, 0); const p = x.getImageData(0, 0, W_, H_).data; for (let i = 0; i < p.length; i += 4) p[i + 3] = a[i];
    const t = this.map = new THREE.DataTexture(new Uint8Array(p.buffer), W_, H_, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; this.atlasK = 1216 / 1280;
  }
  _build(h, bin) {
    this.heads = {}; this.bodies = {}; const geos = []; let nv = 0, ni = 0; const vk = 1 / this.atlasK;
    for (const g of h.geo) {
      const rec = { ...g, geo: g.lod.map((l) => {
        if (!l.tris) return null; const b = new THREE.BufferGeometry(), U = new Uint16Array(bin, l.u, l.verts * 2).slice(); for (let i = 1; i < U.length; i += 2) U[i] = Math.min(65535, U[i] * vk);
        const S = new Uint8Array(bin, l.si, l.verts * 4).slice(), P = new Int16Array(bin, l.p, l.verts * 4); for (let i = 0; i < l.verts; i++) S[i * 4 + 3] = P[i * 4 + 3]; // the fourth influence gives way to the part number
        b.setAttribute('position', new THREE.BufferAttribute(P, 4)); b.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, l.n, l.verts * 4), 4, true)); b.setAttribute('uv', new THREE.BufferAttribute(U, 2, true)); b.setAttribute('aSkin', new THREE.BufferAttribute(S, 4)); b.setAttribute('aWgt', new THREE.BufferAttribute(new Uint8Array(bin, l.sw, l.verts * 4), 4, true)); b.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, l.i, l.tris * 3), 1)); geos.push(b); return b;
      }) }; (g.kind === 'head' ? this.heads : this.bodies)[g.name.replace('head_', '')] = rec;
    }
    this.extras = {}; const white = [h.white[0], h.white[1] * vk]; for (const n of Object.keys(EXTRAS)) { const g = extraGeometry(n, white); this.extras[n] = { geo: g }; geos.push(g); }
    for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
    const pal = this.pal = new THREE.DataTexture(this.data, W, this.max, THREE.RGBAFormat, THREE.FloatType); pal.needsUpdate = true; const U = { uPal: { value: pal } };
    const mat = this.mat = new THREE.MeshLambertMaterial({ map: this.map }); mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U); patchVertex(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTA, vTB;').replace('#include <map_fragment>', 'vec4 pTex = texture2D(map, vMapUv); diffuseColor.rgb = pTex.rgb * mix(vTB, vTA, pTex.a);')
        // faces stay readable in the shade, the way a painter would light them
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 1.42;')
        // painted light: a soft two-tone step instead of an even falloff, and a cool edge against the sky
        .replace('#include <lights_lambert_pars_fragment>', THREE.ShaderChunk.lights_lambert_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', 'float dotNL = smoothstep(-0.10, 0.34, dot( geometryNormal, directLight.direction )) * 0.86;'));
    }; mat.customProgramCacheKey = () => 'people'; cityLit(mat);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U); patchVertex(sh); }; depth.customProgramCacheKey = () => 'peopleDepth';
    const bm = this.mesh = new THREE.BatchedMesh(this.max * 5, nv, ni, mat); bm.name = 'people'; bm.customDepthMaterial = depth; bm.frustumCulled = false; bm.perObjectFrustumCulled = false; bm.sortObjects = false; bm.castShadow = true; bm.receiveShadow = true;
    const id = new Map(geos.map((g) => [g, bm.addGeometry(g)])); for (const r of [...Object.values(this.heads), ...Object.values(this.bodies)]) r.id = r.geo.map((g) => (g ? id.get(g) : -1)); for (const e of Object.values(this.extras)) e.id = id.get(e.geo);
    const m = new THREE.Matrix4(), any = this.extras.cap.id; for (let i = 0; i < this.max; i++) { const p = new Person(this, i); m.identity(); m.elements[1] = i; for (let k = 0; k < 5; k++) { const n = bm.addInstance(any); bm.setMatrixAt(n, m); bm.setVisibleAt(n, false); p.ids.push(n); } this.list.push(p); }
    for (const g of geos) g.dispose?.();
  }
  /** A free person dressed by chance. R: random numbers 0–1; want: { body, head, … } to fix a choice. */
  take(R = Math.random, want = {}) {
    const p = this.list.find((q) => !q.on); if (!p) return null; const pick = (a) => a[Math.floor(R() * a.length) % a.length], L = p.L = {};
    const fem = want.fem ?? R() < .5, old = want.old ?? R() < .13; p.fem = fem; p.old = old;
    L.body = want.body || (fem ? pick(['skirt', 'dress', 'hoodie', 'vest', 'skirt', 'dress', 'vest']) : pick(['hoodie', 'vest', 'vest', 'hoodie', 'shorts'])); L.headK = want.head || (fem ? pick(['d', 'ss', 'hf', 'bf', 'd', 'ss']) : pick(['hm', 'sf', 'bm', 'hm', 'sf']));
    if (old && !want.head) L.headK = fem ? 'bf' : pick(['bm', 'sf']); if (old && L.body === 'shorts') L.body = 'vest';
    const b = p.body = this.bodies[L.body], h = p.head = this.heads[L.headK], J = p.J; for (let i = 0; i < NB; i++) for (let k = 0; k < 3; k++) J[i * 3 + k] = b.joints[i][k]; for (let k = 0; k < 3; k++) J[15 + k] = J[12 + k] + h.neckHead[k]; // this head's own neck length
    // men's clothes on women: narrower shoulders, shorter
    const swap = fem && (L.body === 'hoodie' || L.body === 'vest'); if (swap) for (const [a, k] of [[7, .90], [8, .90], [9, .90], [15, .90], [16, .90], [17, .90]]) J[a * 3] = J[a * 3] - Math.sign(J[a * 3]) * .012 * (k < 1 ? 1 : 0);
    p.s = (swap ? .925 : 1) * (.95 + R() * .11) * (old ? .97 : 1); p.arms = L.body === 'dress' ? .10 : L.body === 'hoodie' ? .04 : .02;
    // colours
    const o = (p.row * W + COL) * 4, D = this.data, set = (i, c, w = 1) => { D[o + i * 4] = c[0]; D[o + i * 4 + 1] = c[1]; D[o + i * 4 + 2] = c[2]; D[o + i * 4 + 3] = w; }, skin = want.skin || SKIN[Math.min(7, Math.floor(R() * R() * 1.25 * 8))], dark = SKIN.indexOf(skin) > 4;
    const hair = want.hair || (old ? pick(HAIR.slice(8)) : R() < .05 && !dark ? pick(FUN) : pick(dark ? HAIR.slice(0, 3) : HAIR.slice(0, 8))), A = want.top || pick(TOPS), Bc = L.body === 'vest' || L.body === 'shorts' || L.body === 'skirt' ? (R() < .34 ? A : pick(SHIRTS)) : A.map((v) => v * .6);
    set(0, skin); set(1, hair); set(2, hair.map((v) => Math.min(1, v * 1.25 + .01))); set(3, A); set(4, Bc); set(5, want.bot || pick(BOTS)); set(6, pick(SHOES)); set(7, pick(BAGS));
    // hats, bags and the rest
    L.head = null; const flat = L.headK === 'bm' || L.headK === 'bf', r = R(); if (want.hat !== undefined) L.head = want.hat; else if (r < (flat ? .34 : .16)) L.head = R() < .55 ? 'cap' : 'beanie'; else if (r > .84) L.head = 'glasses'; else if (r > .79) L.head = 'phones';
    if (L.head === 'cap' || L.head === 'beanie') set(7, pick([...BAGS, ...TOPS])); L.back = want.back !== undefined ? want.back : R() < .17 ? 'pack' : R() < (fem ? .25 : .08) ? 'sling' : null; if (L.body === 'hoodie' && L.back === 'pack' && L.headK === 'ss') L.back = null;
    L.hand = null; L.hang = L.up = false; L.wide = 1; const hat = L.head === 'cap' || L.head === 'beanie'; L.skull = SKULL; L.skullR = SKULL_R;
    const n = b.joints[4], sk = SKULL.map((v, i) => n[i] + h.neckHead[i] + v); D.set([n[0], n[1], n[2], hat ? 1.02 : 0], o + 32); D.set([...sk, 0], o + 36); D.set([...L.skullR, 0], o + 40); if (L.head === 'glasses') { L.skull = h.eye.map((v, i) => (i ? v : h.neckHead[0])); L.skullR = [2 * h.eye[0], 2 * h.eye[0], 2 * h.eye[0]]; }
    p.on = true; p.lod = -1; p.hold = false; p.seat = null; p.free = p.afloat = false; p.look = p.lookP = p.lean = p.gy = 0; p.base = p.prev = p.over = null; p.ow = p.sw = 0; p.overOn = false; p.vis = true; return p;
  }
  /** Give the hand something to hold: 'phone' | 'cup' | 'tote' | 'case' | null. */
  carry(p, what) { p.L.hand = what; p.L.hang = what === 'tote' || what === 'case'; p.L.up = what === 'cup'; p.lod = -1; }
  drop(p) { p.on = false; for (const i of p.ids) this.mesh.setVisibleAt(i, false); p.lod = -1; }
  /** Level of detail 0–2, or 3 for hidden. */
  setLod(p, k) {
    if (p.lod === k) return; p.lod = k; const m = this.mesh, L = p.L, show = (i, id) => { if (id === undefined || id < 0 || k > 2) m.setVisibleAt(p.ids[i], false); else { m.setGeometryIdAt(p.ids[i], id); m.setVisibleAt(p.ids[i], true); } };
    m._visibilityChanged = true; /* a new shape alone does not make the batch rebuild its list */
    show(0, p.body.id[Math.min(k, 2)]); show(1, p.head.id[Math.min(k, 2)]); show(2, L.head && (k < 2 || L.head === 'cap' || L.head === 'beanie') ? this.extras[L.head].id : -1); show(3, L.back ? this.extras[L.back].id : -1); show(4, L.hand && k < 2 ? this.extras[L.hand].id : -1);
  }
  flush() { this.pal.needsUpdate = true; }
}
