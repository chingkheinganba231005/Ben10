import * as THREE from 'three';
import { Character } from './character.js';
import { clamp, damp } from '../core/noise.js';

// The Omnitrix's other forms (Chapter 2). Loaded on demand the first time Ben can turn into them.
export const ALIENS = {
  xlr8: { file: 'xlr8.vrm', cfg: { name: 'XLR8', height: 1.95, fullHeight: true, armIK: false, groundSnap: true, kneeEase: [0.3, 0.15], walkStride: 1.5 } },
  diamondhead: { file: 'diamondhead.vrm', cfg: { name: 'Diamondhead', height: 2.45, fullHeight: true, armIK: false, groundSnap: true, kneeEase: [0.3, 0.15], walkStride: 1.2 } },
  fourarms: { file: 'fourarms.vrm', cfg: { name: 'Four Arms', height: 3.2, fullHeight: true, armIK: false, groundSnap: true, kneeEase: [0.3, 0.15], walkStride: 1.1 } },
  greymatter: { file: 'greymatter.vrm', cfg: { name: 'Grey Matter', height: 0.5, fullHeight: true, armIK: false, groundSnap: true, kneeEase: [0.3, 0.15], walkStride: 0.5 } },
  wildmutt: { file: 'wildmutt.vrm', cfg: { name: 'Wildmutt', height: 1.25, fullHeight: true, armIK: false, groundSnap: false } },
};

export async function loadAlien(assets, name) {
  const def = ALIENS[name];
  const vrm = await assets.vrm(def.file);
  const ch = name === 'wildmutt' ? new Wildmutt(vrm, def.cfg) : name === 'fourarms' ? new FourArms(vrm, def.cfg) : new Character(vrm, def.cfg);
  ch.alien = name;
  return ch;
}

const TAU = Math.PI * 2;

/**
 * Four Arms: the humanoid rig drives the upper pair; the lower pair are extra bones that follow the upper arms' motion
 * (same world-space rotation from their own rest pose), lagging a touch so the four don't move as one block.
 */
class FourArms extends Character {
  constructor(vrm, cfg) {
    super(vrm, cfg);
    this.pairs = [];
    const scene = vrm.scene; scene.updateMatrixWorld(true);
    const rootQ = scene.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const side of ['left', 'right']) for (const n of ['UpperArm', 'LowerArm', 'Hand']) {
      const src = vrm.humanoid.getRawBoneNode(side + n), dst = scene.getObjectByName(side + n + '2');
      if (!src || !dst) continue;
      const rs = rootQ.clone().multiply(src.getWorldQuaternion(new THREE.Quaternion()));
      const rd = rootQ.clone().multiply(dst.getWorldQuaternion(new THREE.Quaternion()));
      this.pairs.push({ src, dst, rsInv: rs.invert(), rd, q: null });
    }
  }
  update(dt, camera) {
    super.update(dt, camera);
    const scene = this.vrm.scene; scene.updateMatrixWorld(true);
    const rootQ = scene.getWorldQuaternion(_q2).invert(), k = 1 - Math.exp(-dt * 14);
    for (const p of this.pairs) { // body-space delta of the upper bone, applied to the lower bone's rest
      const cur = _q3.copy(rootQ).multiply(p.src.getWorldQuaternion(_q4));
      const want = _q5.copy(cur).multiply(p.rsInv).multiply(p.rd);
      p.q = p.q ? p.q.slerp(want, k) : want.clone();
      const parentQ = _q6.copy(rootQ).multiply(p.dst.parent.getWorldQuaternion(_q4)).invert();
      p.dst.quaternion.copy(parentQ.multiply(p.q));
      p.dst.updateMatrixWorld(true);
    }
  }
}
const _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _q5 = new THREE.Quaternion(), _q6 = new THREE.Quaternion();
const _e = new THREE.Euler(), _q = new THREE.Quaternion();

/**
 * Wildmutt runs on all fours, so the human motion capture can't drive him: a procedural quadruped gait instead.
 * Trot (diagonal pairs) at low speed, a bounding gallop at high speed, with spine flex, head carriage and breathing.
 * Normalized VRM bones: identity rest, so rotations are in the body frame (x = pitch, +x swings a limb backwards).
 */
class Wildmutt extends Character {
  constructor(vrm, cfg) {
    super(vrm, cfg);
    this.gait = 0; this.gallop = 0; this.roar = 0; this.crouch = 0;
  }
  setPose(name) { this.pose = name; }
  update(dt, camera) {
    const B = this.bones; this.t += dt; const t = this.t;
    const sp = (this.animSpeed = damp(this.animSpeed, this.speed, 8, dt));
    const run = clamp((sp - 0.15) / 1.2, 0, 1);                       // moving at all
    this.gallop = damp(this.gallop, sp > 4.2 ? 1 : 0, 4, dt);          // trot -> bounding gallop
    const stride = 1.1 + this.gallop * 1.1;
    const prev = this.phase;
    this.phase = (this.phase + dt * Math.max(0.0, sp) / stride) % 1;
    if (this.grounded && sp > 0.4) {
      const a0 = prev, a1 = this.phase, cr = (x) => (a1 >= a0 ? a0 < x && a1 >= x : a0 < x || a1 >= x);
      if (cr(0.0) || cr(0.5)) this.onFootstep?.(this, sp);
    }
    const air = (this.airW = damp(this.airW, this.grounded ? 0 : 1, this.grounded ? 14 : 7, dt));
    // actions: roar (head up, chest back) and pounce/land (crouch)
    if (this.action) { this.actionT += dt; if (this.actionT > this.actionDur) this.action = null; }
    const aK = this.action ? Math.sin(clamp(this.actionT / this.actionDur, 0, 1) * Math.PI) : 0;
    this.roar = damp(this.roar, this.action === 'roar' || this.pose === 'roar' ? 1 : 0, 6, dt);
    this.crouch = damp(this.crouch, (this.action === 'land' ? aK : 0) + (this.pose === 'crouch' ? 1 : 0), 10, dt);
    // smash: rear up on the hind legs (0–45%), slam both front paws down (45–55%), settle
    let up = 0, slam = 0;
    if (this.action === 'smash') {
      const k = clamp(this.actionT / this.actionDur, 0, 1), sm = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
      up = sm(0, 0.42, k) * (1 - sm(0.42, 0.52, k));
      slam = sm(0.42, 0.52, k) * (1 - sm(0.62, 1, k));
    }
    const g = this.gallop, P = this.phase * TAU;
    const amp = run * (0.42 + 0.25 * g), lift = run * (0.55 + 0.3 * g);
    // per-limb phase: trot = diagonal pairs; gallop = fronts together, hinds together, half a cycle apart
    const ph = {
      leftArm: P, rightLeg: P + Math.PI * (1 - g) * 0 + g * Math.PI * 0.9,
      rightArm: P + Math.PI * (1 - g) + g * 0.35, leftLeg: P + Math.PI * (1 - g) + g * (Math.PI * 0.9 + 0.35),
    };
    ph.rightLeg = (1 - g) * P + g * (P + Math.PI * 0.9);
    const breathe = Math.sin(t * 2.1) * 0.03 * (1 - run);
    const sniff = (1 - run) * (Math.sin(t * 0.7) * 0.25 + Math.sin(t * 2.9) * 0.05);
    const set = (b, x, y, z) => { const n = B[b]; if (!n) return; _e.set(x, y, z, 'XYZ'); n.quaternion.setFromEuler(_e); };
    // spine: bounding flex in the gallop, a slight sway in the trot, crouch/roar
    const flex = g * Math.sin(P) * 0.22 * run;
    set('hips', -flex * 0.6 + this.crouch * 0.12 - up * 0.6 + slam * 0.12, Math.sin(P) * 0.05 * run * (1 - g), 0);
    set('spine', flex + breathe - this.roar * 0.25 - up * 0.35 + slam * 0.2, 0, Math.sin(P) * 0.03 * run * (1 - g));
    set('chest', flex * 0.6 - breathe - this.roar * 0.35 - this.crouch * 0.1 - up * 0.3 + slam * 0.25, Math.sin(P + 1) * 0.04 * run * (1 - g), 0);
    set('neck', -0.05 - this.roar * 0.45 + run * 0.12 + this.crouch * 0.15 + Math.sin(P * 2) * 0.04 * run + up * 0.5 - slam * 0.1, sniff * 0.5, 0);
    set('head', -this.roar * 0.4 + run * 0.08 + Math.sin(t * 1.3) * 0.03 * (1 - run), sniff, Math.sin(t * 0.9) * 0.05 * (1 - run));
    // legs. Swing: forward when sin(ph) > 0 (negative x), lifting the lower limb on the way through.
    for (const side of ['left', 'right']) {
      const s = side === 'left' ? 1 : -1;
      const pa = ph[side + 'Arm'], pl = ph[side + 'Leg'];
      const swA = -Math.sin(pa) * amp, upA = Math.max(0, Math.cos(pa)) * lift;   // lift while swinging forward
      const swL = -Math.sin(pl) * amp * 0.9, upL = Math.max(0, Math.cos(pl)) * lift;
      const tuck = air;
      set(side + 'UpperArm', swA - upA * 0.35 - tuck * 0.5 - this.roar * 0.5 + this.crouch * 0.25 - up * 2.4 + slam * 0.35, 0, s * (0.0 + this.crouch * 0.1 + up * 0.25));
      set(side + 'LowerArm', upA * 0.9 + tuck * 0.9 + this.crouch * 0.3 + up * 0.9, 0, 0);
      set(side + 'Hand', -upA * 0.5 - swA * 0.3 - tuck * 0.4 + up * 0.4 - slam * 0.3, 0, 0);
      set(side + 'UpperLeg', swL - upL * 0.3 + tuck * 0.6 - this.crouch * 0.35 + up * 0.6 - slam * 0.1, 0, 0);
      set(side + 'LowerLeg', -upL * 0.7 - tuck * 0.5 + this.crouch * 0.5, 0, 0);
      set(side + 'Foot', upL * 0.5 + tuck * 0.3 - this.crouch * 0.2, 0, 0);
    }
    // body bob: two beats per cycle in the trot, one big bound in the gallop
    const bob = run * ((1 - g) * Math.abs(Math.sin(P)) * 0.035 + g * (0.5 + 0.5 * Math.sin(P - 0.6)) * 0.09) - this.crouch * 0.12 + breathe * 0.2 + up * 0.12 - slam * 0.08;
    const H = this.rest.hips;
    B.hips.position.set(H.x, H.y + bob / this.scale, H.z);
    this.vrm.update(dt);
  }
}
